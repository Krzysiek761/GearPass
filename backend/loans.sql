CREATE TABLE IF NOT EXISTS gearpass_loans (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES gearpass_users(id),
    equipment_id INTEGER NOT NULL,
    equipment_name TEXT NOT NULL,
    borrowed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    due_date DATE NOT NULL,
    returned_at TIMESTAMPTZ,
    -- Only an active loan references the live catalog. Returned loans keep
    -- the original ID and name even when an administrator deletes the item.
    active_equipment_id INTEGER GENERATED ALWAYS AS (
        CASE WHEN returned_at IS NULL THEN equipment_id END
    ) STORED UNIQUE REFERENCES equipment(id) ON DELETE RESTRICT,
    CHECK (due_date >= (borrowed_at AT TIME ZONE 'Europe/Warsaw')::date),
    CHECK (returned_at IS NULL OR returned_at >= borrowed_at)
);

CREATE INDEX IF NOT EXISTS gearpass_loans_user_history
    ON gearpass_loans (user_id, borrowed_at DESC, id DESC);
