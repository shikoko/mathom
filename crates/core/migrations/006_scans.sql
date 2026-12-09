-- Photos the assistant has looked at, and the things it found on them,
-- waiting for someone to check them. A scan leaves the inbox, and this
-- table, once it's been gone through.

CREATE TABLE scans (
    id         TEXT PRIMARY KEY,
    -- The name of the file that was scanned, for the inbox.
    file_name  TEXT NOT NULL,
    -- A copy of the photo, turned upright and made smaller, relative to the
    -- data folder. Crops of it become the photos of the items added.
    path       TEXT NOT NULL,
    width      INTEGER NOT NULL,
    height     INTEGER NOT NULL,
    state      TEXT NOT NULL CHECK (state IN ('scanning', 'done', 'failed')),
    error      TEXT,
    -- What the assistant says the photo shows, like "Desk drawer".
    title      TEXT,
    -- A photo of things, or of a receipt that lists what was bought.
    kind       TEXT NOT NULL DEFAULT 'things' CHECK (kind IN ('things', 'receipt')),
    -- For a receipt: where and when the things on it were bought.
    shop       TEXT,
    bought_on  TEXT,
    model      TEXT,
    millis     INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE suggestions (
    id          TEXT PRIMARY KEY,
    scan_id     TEXT NOT NULL REFERENCES scans (id) ON DELETE CASCADE,
    position    INTEGER NOT NULL,
    name        TEXT NOT NULL CHECK (length(trim(name)) > 0),
    -- Where it is on the photo, as fractions of its width and height.
    box_x       REAL,
    box_y       REAL,
    box_w       REAL,
    box_h       REAL,
    -- Brand, model, colour and the like: a JSON list of {label, value, seen},
    -- where seen says it was read off the photo rather than guessed.
    details     TEXT NOT NULL DEFAULT '[]',
    price_cents INTEGER CHECK (price_cents >= 0),
    price_seen  INTEGER NOT NULL DEFAULT 0,
    tag         TEXT,
    place_id    TEXT REFERENCES places (id) ON DELETE SET NULL,
    place_why   TEXT,
    -- How sure the assistant is of what it is: 1 not sure, 3 sure.
    sure        INTEGER NOT NULL CHECK (sure BETWEEN 1 AND 3),
    -- A question for the owner, when it's unsure or thinks it's not worth adding.
    ask         TEXT,
    -- Small, cheap or throwaway things start unticked.
    leave_out   INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX suggestions_scan ON suggestions (scan_id, position);
