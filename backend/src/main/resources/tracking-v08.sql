-- ReliefMatch v0.8 additive schema. Existing allocations and delivery records are retained.
ALTER TABLE transport_partner ADD COLUMN IF NOT EXISTS max_open_jobs INT NOT NULL DEFAULT 20 CHECK (max_open_jobs BETWEEN 1 AND 500);
ALTER TABLE allocation ADD COLUMN IF NOT EXISTS match_context TEXT;
CREATE TABLE IF NOT EXISTS relief_tracking (
    allocation_id BIGINT PRIMARY KEY REFERENCES allocation(id) ON DELETE CASCADE,
    public_code TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    pickup_scan_at TIMESTAMPTZ,
    pickup_scan_partner BIGINT REFERENCES transport_partner(id),
    pin_hash TEXT,
    pin_salt TEXT,
    pin_issued_at TIMESTAMPTZ,
    pin_expires_at TIMESTAMPTZ,
    pin_attempts INT NOT NULL DEFAULT 0,
    receiver_id BIGINT REFERENCES app_user(id),
    proof_at TIMESTAMPTZ,
    proof_by BIGINT REFERENCES app_user(id),
    proof_ack TEXT,
    last_lat DOUBLE PRECISION,
    last_lon DOUBLE PRECISION,
    last_accuracy DOUBLE PRECISION,
    last_location_at TIMESTAMPTZ,
    location_partner BIGINT REFERENCES transport_partner(id)
);
ALTER TABLE relief_tracking ADD COLUMN IF NOT EXISTS location_session TEXT;
CREATE TABLE IF NOT EXISTS relief_tracking_event (
    id BIGSERIAL PRIMARY KEY,
    allocation_id BIGINT NOT NULL REFERENCES allocation(id) ON DELETE CASCADE,
    event TEXT NOT NULL,
    actor_id BIGINT REFERENCES app_user(id),
    at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS relief_tracking_event_alloc ON relief_tracking_event(allocation_id, id);

-- v0.8.4 admin-only receipt register. Original operational records are never overwritten.
ALTER TABLE allocation ADD COLUMN IF NOT EXISTS receipt_recorded_by BIGINT;
CREATE TABLE IF NOT EXISTS donation_receipt_register (
    allocation_id BIGINT PRIMARY KEY,
    received_at TIMESTAMP,
    snapshot_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    source TEXT NOT NULL CHECK(source IN ('LIVE','LEGACY_BACKFILL')),
    snapshot JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS donation_receipt_register_received ON donation_receipt_register(received_at);
CREATE INDEX IF NOT EXISTS audit_log_at ON audit_log(at);

-- v0.8.4 controlled, non-destructive test results. Tests run only with explicit isolated-environment opt-in.
CREATE TABLE IF NOT EXISTS relief_load_test (
    id BIGSERIAL PRIMARY KEY, started_by TEXT NOT NULL, started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ, request_count INT NOT NULL, concurrency INT NOT NULL, target_p95 INT NOT NULL,
    target_success DOUBLE PRECISION NOT NULL, status TEXT NOT NULL, successes INT, failures INT,
    p50_ms DOUBLE PRECISION, p95_ms DOUBLE PRECISION, p99_ms DOUBLE PRECISION, max_ms DOUBLE PRECISION,
    duration_ms BIGINT, passed BOOLEAN, failure_detail TEXT
);
