-- UC61 database schema (PostgreSQL + PostGIS). Safe to run on every start.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS app_user (
    id            BIGSERIAL PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('DONOR', 'VOLUNTEER', 'COORDINATOR', 'ADMIN')),
    display_name  TEXT NOT NULL,
    organisation  TEXT,
    is_corporate  BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS auth_token (
    token      TEXT PRIMARY KEY,
    user_id    BIGINT NOT NULL REFERENCES app_user(id),
    expires_at TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS item (
    code     TEXT PRIMARY KEY,
    name     TEXT NOT NULL,
    unit     TEXT NOT NULL,
    category TEXT NOT NULL,
    accepted BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS camp (
    id       BIGSERIAL PRIMARY KEY,
    name     TEXT NOT NULL UNIQUE,
    district TEXT NOT NULL,
    address  TEXT NOT NULL,
    lat      DOUBLE PRECISION NOT NULL,
    lon      DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS need (
    id          BIGSERIAL PRIMARY KEY,
    camp_id     BIGINT NOT NULL REFERENCES camp(id),
    item_code   TEXT NOT NULL REFERENCES item(code),
    quantity    INT NOT NULL CHECK (quantity > 0),
    allocated   INT NOT NULL DEFAULT 0,
    delivered   INT NOT NULL DEFAULT 0,
    priority    TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('HIGH', 'MEDIUM', 'LOW')),
    status      TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'VERIFIED', 'REJECTED')),
    note        TEXT,
    posted_by   BIGINT REFERENCES app_user(id),
    verified_by BIGINT REFERENCES app_user(id),
    created_at  TIMESTAMP NOT NULL DEFAULT now(),
    verified_at TIMESTAMP,
    -- Hard database guard: a need can never be over-filled (FR-003)
    CONSTRAINT need_no_overfill CHECK (allocated <= quantity AND delivered <= allocated)
);

CREATE TABLE IF NOT EXISTS offer (
    id               BIGSERIAL PRIMARY KEY,
    donor_id         BIGINT NOT NULL REFERENCES app_user(id),
    channel          TEXT NOT NULL CHECK (channel IN ('TEXT', 'VOICE', 'PHOTO')),
    language         TEXT,
    raw_text         TEXT,
    method           TEXT,
    donor_lat        DOUBLE PRECISION NOT NULL,
    donor_lon        DOUBLE PRECISION NOT NULL,
    area_name        TEXT,
    corporate        BOOLEAN NOT NULL DEFAULT FALSE,
    redirect_message TEXT,
    created_at       TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS offer_line (
    id                 BIGSERIAL PRIMARY KEY,
    offer_id           BIGINT NOT NULL REFERENCES offer(id),
    item_code          TEXT NOT NULL REFERENCES item(code),
    quantity           INT NOT NULL,
    quantity_estimated BOOLEAN NOT NULL DEFAULT FALSE,
    matched_qty        INT NOT NULL DEFAULT 0,
    status             TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS allocation (
    id            BIGSERIAL PRIMARY KEY,
    offer_line_id BIGINT NOT NULL REFERENCES offer_line(id),
    need_id       BIGINT NOT NULL REFERENCES need(id),
    quantity      INT NOT NULL CHECK (quantity > 0),
    distance_km   DOUBLE PRECISION,
    slot_start    TIMESTAMP NOT NULL,
    slot_end      TIMESTAMP NOT NULL,
    status        TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'DELIVERED', 'CANCELLED')),
    created_at    TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
    id       BIGSERIAL PRIMARY KEY,
    username TEXT,
    action   TEXT NOT NULL,
    detail   TEXT,
    at       TIMESTAMP NOT NULL DEFAULT now()
);

-- ===== Version 0.5 additions (safe to run again on an existing database) =====
ALTER TABLE item ADD COLUMN IF NOT EXISTS guide_per_person DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE camp ADD COLUMN IF NOT EXISTS people INT NOT NULL DEFAULT 0;
ALTER TABLE camp ADD COLUMN IF NOT EXISTS contact_name TEXT;
ALTER TABLE camp ADD COLUMN IF NOT EXISTS contact_phone TEXT;
ALTER TABLE camp ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'VERIFIED';
ALTER TABLE camp ADD COLUMN IF NOT EXISTS added_by BIGINT REFERENCES app_user(id);
ALTER TABLE need ADD COLUMN IF NOT EXISTS people_affected INT;
ALTER TABLE need ADD COLUMN IF NOT EXISTS stock_on_hand INT;
ALTER TABLE need ADD COLUMN IF NOT EXISTS requested_quantity INT;
ALTER TABLE need ADD COLUMN IF NOT EXISTS verify_method TEXT;
ALTER TABLE need ADD COLUMN IF NOT EXISTS verify_note TEXT;
ALTER TABLE need ADD COLUMN IF NOT EXISTS reject_reason TEXT;
ALTER TABLE allocation ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMP;

-- ===== Version 0.6 additions (safe to run again on an existing database) =====
-- Users: contact details, sign-in by mobile number, self-registration with approval, transport partner link
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS area_name TEXT;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS lon DOUBLE PRECISION;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS password_changed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS created_via TEXT NOT NULL DEFAULT 'SEED';
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT now();
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS approval TEXT NOT NULL DEFAULT 'APPROVED';
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS approved_by BIGINT;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS partner_id BIGINT;
ALTER TABLE app_user DROP CONSTRAINT IF EXISTS app_user_role_check;
ALTER TABLE app_user ADD CONSTRAINT app_user_role_check
    CHECK (role IN ('DONOR', 'VOLUNTEER', 'COORDINATOR', 'ADMIN', 'TRANSPORT'));

-- Messages to users (shown in the app; this is also the outbox for an SMS provider when one is connected)
CREATE TABLE IF NOT EXISTS notification (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT NOT NULL REFERENCES app_user(id),
    kind       TEXT NOT NULL,
    body       TEXT NOT NULL,
    link       TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT now(),
    read_at    TIMESTAMP
);
CREATE INDEX IF NOT EXISTS notification_user ON notification (user_id, id);

-- Photos kept by the system: proof for a need, photo of an offer
CREATE TABLE IF NOT EXISTS stored_file (
    id          BIGSERIAL PRIMARY KEY,
    kind        TEXT NOT NULL,
    ref_id      BIGINT NOT NULL,
    mime        TEXT NOT NULL,
    data        BYTEA NOT NULL,
    sha256      TEXT NOT NULL,
    uploaded_by BIGINT REFERENCES app_user(id),
    uploaded_at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stored_file_ref ON stored_file (kind, ref_id);
CREATE INDEX IF NOT EXISTS stored_file_hash ON stored_file (sha256);

-- Settings changed from the Admin screen (AI model connection, feature switches, map key)
CREATE TABLE IF NOT EXISTS app_setting (
    setting_key   TEXT PRIMARY KEY,
    setting_value TEXT NOT NULL,
    updated_by    TEXT,
    updated_at    TIMESTAMP NOT NULL DEFAULT now()
);

-- Near matches: an offered item that may be accepted for a different needed item, after a coordinator approves
CREATE TABLE IF NOT EXISTS item_substitute (
    need_item  TEXT NOT NULL REFERENCES item(code),
    offer_item TEXT NOT NULL REFERENCES item(code),
    note       TEXT,
    PRIMARY KEY (need_item, offer_item)
);

-- Transport and courier partners who pick up donations
CREATE TABLE IF NOT EXISTS transport_partner (
    id        BIGSERIAL PRIMARY KEY,
    name      TEXT NOT NULL UNIQUE,
    kind      TEXT NOT NULL,
    phone     TEXT,
    districts TEXT NOT NULL DEFAULT 'ALL',
    active    BOOLEAN NOT NULL DEFAULT TRUE
);

ALTER TABLE offer ADD COLUMN IF NOT EXISTS delivery_mode TEXT NOT NULL DEFAULT 'SELF';
ALTER TABLE offer ADD COLUMN IF NOT EXISTS pickup_address TEXT;
ALTER TABLE offer ADD COLUMN IF NOT EXISTS pickup_phone TEXT;
ALTER TABLE offer ADD COLUMN IF NOT EXISTS suggestion_need_ids TEXT;

-- An allocation can now wait for approval (PROPOSED), be declined, and carry pickup details
ALTER TABLE allocation ADD COLUMN IF NOT EXISTS near_match BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE allocation ADD COLUMN IF NOT EXISTS decided_by BIGINT REFERENCES app_user(id);
ALTER TABLE allocation ADD COLUMN IF NOT EXISTS decided_at TIMESTAMP;
ALTER TABLE allocation ADD COLUMN IF NOT EXISTS decision_note TEXT;
ALTER TABLE allocation ADD COLUMN IF NOT EXISTS partner_id BIGINT REFERENCES transport_partner(id);
ALTER TABLE allocation ADD COLUMN IF NOT EXISTS pickup_status TEXT;
ALTER TABLE allocation ALTER COLUMN slot_start DROP NOT NULL;
ALTER TABLE allocation ALTER COLUMN slot_end DROP NOT NULL;
ALTER TABLE allocation DROP CONSTRAINT IF EXISTS allocation_status_check;
ALTER TABLE allocation ADD CONSTRAINT allocation_status_check
    CHECK (status IN ('PROPOSED', 'SCHEDULED', 'DELIVERED', 'CANCELLED', 'DECLINED'));

-- Indexes for many users at the same time
CREATE INDEX IF NOT EXISTS need_status ON need (status);
CREATE INDEX IF NOT EXISTS need_camp_item ON need (camp_id, item_code);
CREATE INDEX IF NOT EXISTS allocation_line ON allocation (offer_line_id);
CREATE INDEX IF NOT EXISTS allocation_need ON allocation (need_id);
CREATE INDEX IF NOT EXISTS allocation_status ON allocation (status);
CREATE INDEX IF NOT EXISTS offer_donor ON offer (donor_id);
CREATE INDEX IF NOT EXISTS offer_line_offer ON offer_line (offer_id);
CREATE INDEX IF NOT EXISTS auth_token_user ON auth_token (user_id);

-- Danger zones: areas that are unsafe right now (flood, cyclone, ...). Shown as shaded circles on every map.
CREATE TABLE IF NOT EXISTS danger_zone (
    id         BIGSERIAL PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE,
    hazard     TEXT NOT NULL CHECK (hazard IN ('FLOOD', 'CYCLONE', 'EARTHQUAKE', 'FIRE', 'LANDSLIDE', 'HEATWAVE', 'OTHER')),
    level      TEXT NOT NULL CHECK (level IN ('WATCH', 'WARNING', 'SEVERE')),
    lat        DOUBLE PRECISION NOT NULL,
    lon        DOUBLE PRECISION NOT NULL,
    radius_km  DOUBLE PRECISION NOT NULL CHECK (radius_km >= 1 AND radius_km <= 300),
    advice     TEXT,
    active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_by BIGINT REFERENCES app_user(id),
    created_at TIMESTAMP NOT NULL DEFAULT now(),
    closed_at  TIMESTAMP
);

-- ===== Version 0.7 additions (safe to run again on an existing database) =====
-- Pickup: the day and the time window the donor asked for
ALTER TABLE offer ADD COLUMN IF NOT EXISTS pickup_date DATE;
ALTER TABLE offer ADD COLUMN IF NOT EXISTS pickup_window TEXT;
-- An offer can also be a list of items picked by the donor (LIST)
ALTER TABLE offer DROP CONSTRAINT IF EXISTS offer_channel_check;
ALTER TABLE offer ADD CONSTRAINT offer_channel_check CHECK (channel IN ('TEXT', 'VOICE', 'PHOTO', 'LIST'));

-- Camps anywhere in India: the state, and who approved or rejected a location added by a volunteer
ALTER TABLE camp ADD COLUMN IF NOT EXISTS state TEXT;
ALTER TABLE camp ADD COLUMN IF NOT EXISTS decided_by BIGINT REFERENCES app_user(id);
ALTER TABLE camp ADD COLUMN IF NOT EXISTS decided_at TIMESTAMP;
ALTER TABLE camp ADD COLUMN IF NOT EXISTS reject_reason TEXT;

-- Several needs posted together share one proof photo
ALTER TABLE need ADD COLUMN IF NOT EXISTS batch_id BIGINT;

-- Live location: when the person's position was last saved
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS located_at TIMESTAMP;

-- Standby stock: items a donor offered that no camp needed at that moment. When a camp asks for the item
-- later, the donor is asked whether they can still give it.
CREATE TABLE IF NOT EXISTS standby (
    id            BIGSERIAL PRIMARY KEY,
    offer_line_id BIGINT NOT NULL REFERENCES offer_line(id),
    donor_id      BIGINT NOT NULL REFERENCES app_user(id),
    item_code     TEXT NOT NULL REFERENCES item(code),
    quantity      INT NOT NULL CHECK (quantity > 0),
    lat           DOUBLE PRECISION NOT NULL,
    lon           DOUBLE PRECISION NOT NULL,
    area_name     TEXT,
    status        TEXT NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING', 'ASKED', 'GIVEN', 'WITHDRAWN')),
    need_id       BIGINT REFERENCES need(id),
    asked_at      TIMESTAMP,
    created_at    TIMESTAMP NOT NULL DEFAULT now(),
    closed_at     TIMESTAMP
);
CREATE INDEX IF NOT EXISTS standby_item ON standby (item_code, status);
CREATE INDEX IF NOT EXISTS standby_donor ON standby (donor_id, status);
ALTER TABLE camp ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT now();
