-- A room can be split into zones, like the kitchen and the living area of
-- an open-plan room: home > level > room > zone. Zones sit on the room's
-- floor plan like rooms on a level, and hold furniture and things.
-- SQLite can't change a CHECK constraint in place, so the table is rebuilt.
-- Foreign keys are off while migrations run, and checked before commit.

CREATE TABLE places_new (
    id           TEXT PRIMARY KEY,
    parent_id    TEXT REFERENCES places (id) ON DELETE RESTRICT,
    kind         TEXT NOT NULL CHECK (kind IN ('home', 'level', 'room', 'zone', 'furniture', 'container')),
    name         TEXT NOT NULL CHECK (length(trim(name)) > 0),
    position     INTEGER NOT NULL DEFAULT 0,
    -- Position on its level's floor plan: a box for rooms and zones, a point for furniture.
    plan_x       REAL,
    plan_y       REAL,
    plan_w       REAL,
    plan_h       REAL,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    color        TEXT,
    plan_outline TEXT
);

INSERT INTO places_new (id, parent_id, kind, name, position, plan_x, plan_y, plan_w, plan_h, created_at, updated_at, color, plan_outline)
SELECT id, parent_id, kind, name, position, plan_x, plan_y, plan_w, plan_h, created_at, updated_at, color, plan_outline
FROM places;

DROP TABLE places;
ALTER TABLE places_new RENAME TO places;
CREATE INDEX places_parent ON places (parent_id);
