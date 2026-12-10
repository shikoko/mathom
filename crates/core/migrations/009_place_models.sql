-- 3D scans of furniture, made with a phone app like Polycam or 3D Scanner
-- App and dropped on the house. Each piece has one at most. The file is kept
-- as it came, with the files it uses beside it, and a light copy is what the
-- house draws. Both live under models/<place id>/ in the data folder.

CREATE TABLE place_models (
    place_id        TEXT PRIMARY KEY REFERENCES places (id) ON DELETE CASCADE,
    -- The name of the file as it came, like "couch.glb".
    file_name       TEXT NOT NULL,
    -- Relative to the data folder: the file as it came, and the light copy.
    original        TEXT NOT NULL,
    light           TEXT NOT NULL,
    size            INTEGER NOT NULL,
    light_size      INTEGER NOT NULL,
    triangles       INTEGER NOT NULL,
    light_triangles INTEGER NOT NULL,
    -- How big it is, in metres: across its front, front to back, and tall.
    width           REAL NOT NULL,
    depth           REAL NOT NULL,
    height          REAL NOT NULL,
    -- How far it's turned from standing with its back to the nearest wall,
    -- in radians.
    turn            REAL NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);
