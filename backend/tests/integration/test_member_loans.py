"""Exercise the whole HTTP API against a fresh, isolated test PostgreSQL database."""

import os
import secrets
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4
from zoneinfo import ZoneInfo

import psycopg2
from fastapi.testclient import TestClient
from psycopg2 import sql
from psycopg2.extensions import make_dsn


@unittest.skipUnless(os.environ.get("GEARPASS_TEST_POSTGRES_DSN"), "requires test PostgreSQL")
class MemberLoanTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        base_dsn = os.environ["GEARPASS_TEST_POSTGRES_DSN"]
        database = "gearpass_test_" + uuid4().hex
        admin = psycopg2.connect(base_dsn)
        cls.addClassCleanup(admin.close)
        admin.autocommit = True
        cursor = admin.cursor()
        cls.addClassCleanup(cursor.close)
        cursor.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(database)))
        cls.addClassCleanup(cursor.execute, sql.SQL("DROP DATABASE {}").format(sql.Identifier(database)))
        test_dsn = make_dsn(base_dsn, dbname=database)
        test_db = psycopg2.connect(test_dsn)
        cls.addClassCleanup(test_db.close)
        test_db.autocommit = True
        cursor = test_db.cursor()
        cls.addClassCleanup(cursor.close)
        cursor.execute(
            "CREATE TABLE equipment (id serial PRIMARY KEY, name text NOT NULL, "
            "category text NOT NULL, status text NOT NULL)"
        )
        # A pre-existing item has a catalog status but no identified borrower.
        cursor.execute("INSERT INTO equipment(name, category, status) VALUES (%s, %s, %s) RETURNING id",
                       ("Starsze gogle", "VR", "Wypożyczony"))
        cls.legacy_id = cursor.fetchone()[0]
        backend = Path(__file__).resolve().parents[2]
        for _ in range(2):
            for filename in ("schema.sql", "loans.sql"):
                cursor.execute((backend / filename).read_text(encoding="utf-8"))
        key = secrets.token_urlsafe(32)
        cls.admin_headers = {"X-GearPass-Key": key}
        settings = patch.dict(os.environ, {
            "GEARPASS_DB_DSN": test_dsn,
            "GEARPASS_WRITE_KEY": key,
        })
        settings.start()
        cls.addClassCleanup(settings.stop)
        # Import after selecting the test database so the application's settings use it.
        from main import app
        cls.app = app

    def client(self):
        client = TestClient(self.app, base_url="https://testserver")
        self.addCleanup(client.close)
        return client

    def ok(self, response):
        self.assertIn(response.status_code, (200, 201), response.text)
        return response.json()

    def member(self):
        client = self.client()
        credentials = {"username": "test_" + uuid4().hex[:12], "password": secrets.token_urlsafe(16)}
        response = client.post("/api/auth/register", json=credentials)
        user = self.ok(response)["user"]
        self.assertEqual(self.ok(client.get("/api/auth/me"))["user"], user)
        cookie = response.headers["set-cookie"].lower()
        for flag in ("secure", "httponly", "samesite="):
            self.assertIn(flag, cookie)
        return client, credentials

    def equipment(self, client):
        body = {"name": "Statyw testowy", "category": "Foto"}
        result = self.ok(client.post("/api/equipment", json=body, headers=self.admin_headers))
        return result["data"]["id"]

    def borrow(self, client, item_id, days=3):
        day = datetime.now(ZoneInfo("Europe/Warsaw")).date() + timedelta(days=days)
        return client.post("/api/loans", json={"equipment_id": item_id, "due_date": day.isoformat()})

    def test_authentication_and_revocation(self):
        member, creds = self.member()
        guest = self.client()
        self.assertIsNone(self.ok(guest.get("/api/auth/me"))["user"])
        self.assertEqual(guest.post("/api/auth/register", json=creds).status_code, 409)
        self.assertEqual(guest.post("/api/auth/login", json={**creds, "password": "wrong-password"}).status_code, 401)
        self.assertEqual(guest.get("/api/loans/me").status_code, 401)
        self.assertEqual(self.borrow(guest, self.legacy_id).status_code, 401)
        saved_session = member.cookies.get("gearpass_session")
        self.ok(member.post("/api/auth/logout"))
        guest.cookies.set("gearpass_session", saved_session)
        self.assertIsNone(self.ok(guest.get("/api/auth/me"))["user"])
        self.assertEqual(self.ok(guest.post("/api/auth/login", json=creds))["user"]["username"], creds["username"])

    def test_owned_loan_persistence_and_equipment_crud(self):
        owner, credentials = self.member()
        other, _ = self.member()
        guest = self.client()
        item = self.equipment(guest)
        url = f"/api/equipment/{item}"
        self.assertEqual(owner.post("/api/loans", json={"equipment_id": item}).status_code, 422)
        self.assertEqual(self.borrow(owner, item, -1).status_code, 422)
        loan = self.ok(self.borrow(owner, item))
        self.assertEqual(loan["equipment_id"], item)
        self.assertIsNone(loan["returned_at"])
        self.assertTrue(loan["borrowed_at"])
        self.assertEqual(loan["due_date"], (datetime.now(ZoneInfo("Europe/Warsaw")).date() + timedelta(days=3)).isoformat())
        loan_url = f"/api/loans/{loan['id']}/return"
        self.assertEqual(self.borrow(other, item).status_code, 409)
        self.assertEqual(other.post(loan_url).status_code, 404)
        self.assertEqual(self.ok(other.get("/api/loans/me")), [])
        self.assertEqual(self.ok(owner.get("/api/loans/me")), [loan])
        overview = "/api/loans/overview"
        self.assertEqual(other.get(overview).status_code, 403)
        active = self.ok(guest.get(overview, headers=self.admin_headers))
        managed_loan = next(row for row in active if row["id"] == loan["id"])
        self.assertEqual(managed_loan["username"], credentials["username"])
        self.assertEqual(managed_loan["due_date"], loan["due_date"])
        public_item = next(row for row in self.ok(guest.get("/api/equipment")) if row["id"] == item)
        self.assertEqual(public_item["status"], "Wypożyczony")
        self.assertNotIn(credentials["username"], str(public_item))
        self.assertEqual(guest.delete(url).status_code, 403)
        self.assertEqual(guest.delete(url, headers=self.admin_headers).status_code, 409)
        changed = {"name": "Statyw po edycji", "category": "Foto", "status": "Dostępny"}
        self.assertEqual(guest.put(url, json=changed, headers=self.admin_headers).status_code, 409)
        self.ok(guest.put(url, json={**changed, "status": "Wypożyczony"}, headers=self.admin_headers))
        self.ok(owner.post("/api/auth/logout"))
        fresh = self.client()
        self.ok(fresh.post("/api/auth/login", json=credentials))
        self.assertEqual(self.ok(fresh.get("/api/loans/me"))[0]["id"], loan["id"])
        returned = self.ok(fresh.post(loan_url))
        self.assertTrue(returned["returned_at"])
        self.assertNotIn(loan["id"], [row["id"] for row in self.ok(guest.get(overview, headers=self.admin_headers))])
        self.assertEqual(self.ok(fresh.post(loan_url))["returned_at"], returned["returned_at"])
        self.assertEqual(next(row["status"] for row in self.ok(guest.get("/api/equipment")) if row["id"] == item), "Dostępny")
        self.ok(guest.delete(url, headers=self.admin_headers))
        self.assertNotIn(item, [row["id"] for row in self.ok(guest.get("/api/equipment"))])
        self.assertEqual(self.ok(fresh.get("/api/loans/me"))[0]["id"], loan["id"])
        self.assertEqual(self.borrow(fresh, self.legacy_id).status_code, 409)

    def test_simultaneous_borrow_has_one_owner(self):
        clients = [self.member()[0], self.member()[0]]
        item = self.equipment(self.client())
        ready = Barrier(2, timeout=10)

        def attempt(client):
            ready.wait()
            return self.borrow(client, item, days=0)

        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(attempt, clients))
        self.assertCountEqual([resp.status_code for resp in responses], [201, 409])
        for client, response in zip(clients, responses):
            owned = self.ok(client.get("/api/loans/me"))
            self.assertEqual(len(owned), 1 if response.status_code == 201 else 0)


if __name__ == "__main__":
    unittest.main()
