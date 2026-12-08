-- Mathom schema, version 1.
-- Ids are UUIDv7 strings so records can later be synced between devices.
-- Dates are ISO 8601 text: 'YYYY-MM-DD' for calendar dates, RFC 3339 UTC for timestamps.

CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- Where things are: home > room > furniture > container (containers can nest).
CREATE TABLE places (
    id         TEXT PRIMARY KEY,
    parent_id  TEXT REFERENCES places (id) ON DELETE RESTRICT,
    kind       TEXT NOT NULL CHECK (kind IN ('home', 'room', 'furniture', 'container')),
    name       TEXT NOT NULL CHECK (length(trim(name)) > 0),
    position   INTEGER NOT NULL DEFAULT 0,
    -- Position on the home's floor plan: a rectangle for rooms, a point for furniture.
    plan_x     REAL,
    plan_y     REAL,
    plan_w     REAL,
    plan_h     REAL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX places_parent ON places (parent_id);

CREATE TABLE items (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL CHECK (length(trim(name)) > 0),
    place_id       TEXT REFERENCES places (id) ON DELETE RESTRICT,
    price_cents    INTEGER CHECK (price_cents >= 0),
    currency       TEXT,
    purchased_on   TEXT,
    purchased_from TEXT,
    serial         TEXT,
    warranty_until TEXT,
    notes          TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
);

CREATE INDEX items_place ON items (place_id);
CREATE INDEX items_warranty ON items (warranty_until);
CREATE INDEX items_created ON items (created_at);

CREATE TABLE item_tags (
    item_id TEXT NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    tag     TEXT NOT NULL,
    PRIMARY KEY (item_id, tag)
);

-- Photos and files. The bytes live on disk under the data folder; `path` is
-- relative to it and always uses forward slashes.
CREATE TABLE attachments (
    id         TEXT PRIMARY KEY,
    item_id    TEXT NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    kind       TEXT NOT NULL CHECK (kind IN ('photo', 'file')),
    label      TEXT,
    file_name  TEXT NOT NULL,
    path       TEXT NOT NULL,
    mime       TEXT,
    size       INTEGER NOT NULL,
    position   INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX attachments_item ON attachments (item_id, kind, position);

-- Full-text index over items, kept in step by the application.
CREATE VIRTUAL TABLE item_search USING fts5 (
    item_id UNINDEXED,
    name,
    tags,
    place,
    details,
    tokenize = 'unicode61 remove_diacritics 2'
);
