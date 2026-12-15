-- A room keeps one scan of each kind: a mesh for its shape (its walls, its
-- size, the furniture it finds) and a splat for how it looks. So a model is
-- a place's and a kind's, not just a place's. Furniture still has a mesh.

CREATE TABLE place_models_new (
    place_id        TEXT NOT NULL REFERENCES places (id) ON DELETE CASCADE,
    kind            TEXT NOT NULL DEFAULT 'mesh' CHECK (kind IN ('mesh', 'splat')),
    file_name       TEXT NOT NULL,
    original        TEXT NOT NULL,
    light           TEXT NOT NULL,
    size            INTEGER NOT NULL,
    light_size      INTEGER NOT NULL,
    triangles       INTEGER NOT NULL,
    light_triangles INTEGER NOT NULL,
    width           REAL NOT NULL,
    depth           REAL NOT NULL,
    height          REAL NOT NULL,
    turn            REAL NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    outline         TEXT,
    ceiling         REAL,
    at_x            REAL,
    at_y            REAL,
    PRIMARY KEY (place_id, kind)
);

INSERT INTO place_models_new (place_id, kind, file_name, original, light, size, light_size,
    triangles, light_triangles, width, depth, height, turn, created_at, updated_at, outline,
    ceiling, at_x, at_y)
SELECT place_id, kind, file_name, original, light, size, light_size, triangles,
    light_triangles, width, depth, height, turn, created_at, updated_at, outline, ceiling,
    at_x, at_y
FROM place_models;

DROP TABLE place_models;
ALTER TABLE place_models_new RENAME TO place_models;
