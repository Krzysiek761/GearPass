"""Member accounts and server-side browser sessions for the shared catalog."""

import hashlib
import os
import re
import secrets
from contextlib import closing, contextmanager
from urllib.parse import urlsplit

import psycopg2
from fastapi import APIRouter, HTTPException, Request, Response
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, SecretStr

router = APIRouter(prefix="/api/auth", tags=["Konta"])
COOKIE_NAME = "gearpass_session"
SESSION_SECONDS = 7 * 24 * 60 * 60
PASSWORD_ITERATIONS = 600_000
DUMMY_SALT = secrets.token_bytes(16)
USERNAME = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{2,31}")
SESSION_TOKEN = re.compile(r"[a-zA-Z0-9_-]{43}")


class Credentials(BaseModel):
    username: str
    password: SecretStr


def database_dsn():
    dsn = os.environ.get("GEARPASS_DB_DSN")
    if not dsn:
        raise HTTPException(503, "Konta i wypożyczenia wymagają połączenia z PostgreSQL.")
    return dsn


@contextmanager
def transaction():
    """Commit all changes together, including session creation during registration."""
    try:
        with closing(psycopg2.connect(database_dsn(), connect_timeout=3)) as connection:
            with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
                cursor.execute("SET LOCAL statement_timeout = '3s'")
                yield cursor
    except psycopg2.Error as exc:
        raise HTTPException(503, "Baza danych jest niedostępna.") from exc


def protect_browser_write(request):
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    origin = request.headers.get("origin")
    if origin:
        try:
            source = urlsplit(origin)
            expected_host = request.headers.get("host", "").lower()
            if source.scheme not in {"http", "https"} or source.netloc.lower() != expected_host:
                raise ValueError("unexpected origin")
        except ValueError:
            raise HTTPException(403, "Otwórz formularz na stronie GearPass.") from None
    if request.headers.get("sec-fetch-site") in {"cross-site", "same-site"}:
        raise HTTPException(403, "Otwórz formularz na stronie GearPass.")


def no_cache(response):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Vary"] = "Cookie"


def token_hash(request):
    token = request.cookies.get(COOKIE_NAME, "")
    if SESSION_TOKEN.fullmatch(token):
        return hashlib.sha256(token.encode("ascii")).digest()
    return None


def find_user(request):
    database_dsn()
    digest = token_hash(request)
    if digest is None:
        return None
    with transaction() as cursor:
        cursor.execute(
            "SELECT u.id, u.username FROM gearpass_users u "
            "JOIN gearpass_sessions s ON s.user_id = u.id "
            "WHERE s.token_hash = %s AND s.expires_at > now()",
            (digest,),
        )
        return cursor.fetchone()


def require_user(request: Request, response: Response):
    protect_browser_write(request)
    no_cache(response)
    user = find_user(request)
    if user is None:
        raise HTTPException(401, "Zaloguj się, aby zarządzać swoimi wypożyczeniami.")
    return user


def consume_attempts(request, action, username):
    # Use the connection peer supplied by the ASGI server, not a client-provided header.
    peer = request.client.host if request.client else "unknown"
    budgets = [(f"{action}/peer/{peer}", 60 if action == "register" else 240)]
    if action == "login":
        budgets.append((f"{action}/peer/{peer}/{username}", 15))
    # Limits must commit even when the subsequent password check fails.
    with transaction() as cursor:
        cursor.execute("DELETE FROM gearpass_auth_limits WHERE expires_at <= now()")
        for name, limit in budgets:
            bucket = hashlib.sha256(name.encode("utf-8")).digest()
            cursor.execute(
                "INSERT INTO gearpass_auth_limits(bucket, attempts, expires_at) "
                "VALUES (%s, 1, now() + interval '10 minutes') "
                "ON CONFLICT (bucket) DO UPDATE SET attempts = gearpass_auth_limits.attempts + 1 "
                "RETURNING attempts, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expires_at - now())))) AS retry_after",
                (bucket,),
            )
            row = cursor.fetchone()
            if row["attempts"] > limit:
                break
        else:
            return
    raise HTTPException(
        429, "Za dużo prób. Spróbuj ponownie później.",
        headers={"Retry-After": str(int(row["retry_after"]))},
    )


def read_credentials(payload):
    username = payload.username.strip()
    if not USERNAME.fullmatch(username):
        raise HTTPException(
            422, "Login musi mieć od 3 do 32 znaków. Zacznij od litery lub cyfry. "
            "Możesz użyć liter bez polskich znaków, cyfr, kropki, myślnika i podkreślenia.",
        )
    password = payload.password.get_secret_value()
    if not 8 <= len(password) <= 128:
        raise HTTPException(422, "Hasło musi mieć od 8 do 128 znaków.")
    return username.lower(), password


def hash_password(password, salt, iterations):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)


def start_session(cursor, request, user_id):
    old_hash = token_hash(request)
    if old_hash is not None:
        cursor.execute("DELETE FROM gearpass_sessions WHERE token_hash = %s", (old_hash,))
    cursor.execute("DELETE FROM gearpass_sessions WHERE expires_at <= now()")
    token = secrets.token_urlsafe(32)
    digest = hashlib.sha256(token.encode("ascii")).digest()
    cursor.execute(
        "INSERT INTO gearpass_sessions (token_hash, user_id, expires_at) "
        "VALUES (%s, %s, now() + %s * interval '1 second')",
        (digest, user_id, SESSION_SECONDS),
    )
    return token


def set_session(response, token):
    no_cache(response)
    response.set_cookie(
        COOKIE_NAME, token, path="/", max_age=SESSION_SECONDS,
        secure=True, httponly=True, samesite="lax",
    )


@router.post("/register", status_code=201)
def register(payload: Credentials, request: Request, response: Response):
    protect_browser_write(request)
    username, password = read_credentials(payload)
    consume_attempts(request, "register", username)
    salt = secrets.token_bytes(16)
    digest = hash_password(password, salt, PASSWORD_ITERATIONS)
    with transaction() as cursor:
        cursor.execute(
            "INSERT INTO gearpass_users (username, password_salt, password_hash, password_iterations) "
            "VALUES (%s, %s, %s, %s) ON CONFLICT (username) DO NOTHING RETURNING id, username",
            (username, salt, digest, PASSWORD_ITERATIONS),
        )
        user = cursor.fetchone()
        if user is None:
            raise HTTPException(409, "Ten login jest już zajęty. Wybierz inny lub się zaloguj.")
        token = start_session(cursor, request, user["id"])
    set_session(response, token)
    return {"user": user}


@router.post("/login")
def login(payload: Credentials, request: Request, response: Response):
    protect_browser_write(request)
    username, password = read_credentials(payload)
    consume_attempts(request, "login", username)
    with transaction() as cursor:
        cursor.execute(
            "SELECT id, username, password_salt, password_hash, password_iterations "
            "FROM gearpass_users WHERE username = %s", (username,),
        )
        row = cursor.fetchone()
    # Derive a password hash even for an unregistered username.
    salt = bytes(row["password_salt"]) if row else DUMMY_SALT
    count = row["password_iterations"] if row else PASSWORD_ITERATIONS
    expected = bytes(row["password_hash"]) if row else bytes(32)
    matches = secrets.compare_digest(hash_password(password, salt, count), expected)
    if not matches or row is None:
        raise HTTPException(401, "Nieprawidłowy login lub hasło.")
    with transaction() as cursor:
        token = start_session(cursor, request, row["id"])
    set_session(response, token)
    return {"user": {"id": row["id"], "username": row["username"]}}


@router.get("/me")
def me(request: Request, response: Response):
    no_cache(response)
    return {"user": find_user(request)}


@router.post("/logout")
def logout(request: Request, response: Response):
    protect_browser_write(request)
    database_dsn()
    digest = token_hash(request)
    if digest is not None:
        with transaction() as cursor:
            cursor.execute("DELETE FROM gearpass_sessions WHERE token_hash = %s", (digest,))
    no_cache(response)
    response.delete_cookie(COOKIE_NAME, path="/", secure=True, httponly=True, samesite="lax")
    return {"user": None}
