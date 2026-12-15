-- Renewals and reminders: what ends, renews by itself or falls due on a
-- date, like a passport, a policy or a boiler service. Warranties stay on
-- their items and are listed beside these.

CREATE TABLE renewals (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL CHECK (length(trim(name)) > 0),
    -- Documents, insurance, subscriptions, car, home or warranties, as
    -- RenewalKind writes it. Not listed in a CHECK here: the schema is
    -- stored as plain text, and the vault's words must never be on disk.
    kind          TEXT NOT NULL,
    -- The next date, 'YYYY-MM-DD'.
    date          TEXT NOT NULL,
    -- What happens on it: it ends, it renews by itself, or it falls due.
    verb          TEXT NOT NULL CHECK (verb IN ('ends', 'renews', 'due')),
    -- How often it comes round, every_n months or years; both null for once.
    every_n       INTEGER CHECK (every_n IS NULL OR every_n > 0),
    every_unit    TEXT CHECK (every_unit IN ('month', 'year')),
    -- How many days before the date it starts reminding.
    remind_days   INTEGER NOT NULL DEFAULT 30 CHECK (remind_days >= 0),
    -- Where its paper, card or thing is kept, and the item it's for.
    place_id      TEXT REFERENCES places (id) ON DELETE SET NULL,
    item_id       TEXT REFERENCES items (id) ON DELETE SET NULL,
    note          TEXT,
    -- The day it was last said to be dealt with, and a reminder put off.
    renewed_on    TEXT,
    snoozed_until TEXT,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);

CREATE INDEX renewals_date ON renewals (date);

-- Reminders already shown, so each comes once: by renewal ('item:<id>' for
-- a warranty), the date it was for, and how many days before it (-1 once
-- it's overdue).
CREATE TABLE reminders_shown (
    renewal  TEXT NOT NULL,
    for_date TEXT NOT NULL,
    lead     INTEGER NOT NULL,
    shown_at TEXT NOT NULL,
    PRIMARY KEY (renewal, for_date, lead)
);
