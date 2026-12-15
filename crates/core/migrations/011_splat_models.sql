-- A scan is a mesh (its light copy a GLB) or a Gaussian splat: millions of
-- soft coloured dots, from apps like Scaniverse or Polycam (its light copy
-- an SPZ). Rooms can have either; furniture has meshes.
ALTER TABLE place_models ADD COLUMN kind TEXT NOT NULL DEFAULT 'mesh'
    CHECK (kind IN ('mesh', 'splat'));

-- An item's own scan, shown turning on its page. Kept like a place's, under
-- models/items/<item id>/ in the data folder.
CREATE TABLE item_models (
    item_id         TEXT PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
    kind            TEXT NOT NULL CHECK (kind IN ('mesh', 'splat')),
    file_name       TEXT NOT NULL,
    -- Relative to the data folder: the file as it came, and the light copy.
    original        TEXT NOT NULL,
    light           TEXT NOT NULL,
    size            INTEGER NOT NULL,
    light_size      INTEGER NOT NULL,
    -- A mesh's triangles; a splat's splats.
    triangles       INTEGER NOT NULL,
    light_triangles INTEGER NOT NULL,
    -- How big it is, in metres: across, front to back, and tall.
    width           REAL NOT NULL,
    depth           REAL NOT NULL,
    height          REAL NOT NULL,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);
