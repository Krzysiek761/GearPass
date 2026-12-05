-- Apply once per database, including existing GearPass installations.
BEGIN;
CREATE TABLE IF NOT EXISTS gearpass_users (
    id BIGSERIAL PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_salt BYTEA NOT NULL,
    password_hash BYTEA NOT NULL,
    password_iterations INTEGER NOT NULL CHECK (password_iterations > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (username = lower(username))
);
CREATE TABLE IF NOT EXISTS gearpass_sessions (
    token_hash BYTEA PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES gearpass_users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS gearpass_session_expiry ON gearpass_sessions(expires_at);
CREATE TABLE IF NOT EXISTS gearpass_auth_limits (
    bucket BYTEA PRIMARY KEY,
    attempts INTEGER NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS gearpass_auth_limit_expiry ON gearpass_auth_limits(expires_at);
COMMIT;
