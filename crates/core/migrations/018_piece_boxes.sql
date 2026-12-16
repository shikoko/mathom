-- Furniture in a room's scan. A room's scan is one model, the room and all
-- in it. Where it has a piece (a box in the scan's own metres: its middle,
-- the way its width runs, and its size) lets the piece be lifted out of it,
-- to be moved and turned. A room's mesh and splat scans each have their own.

CREATE TABLE piece_boxes (
    place_id TEXT NOT NULL REFERENCES places (id) ON DELETE CASCADE,
    room_id  TEXT NOT NULL REFERENCES places (id) ON DELETE CASCADE,
    kind     TEXT NOT NULL CHECK (kind IN ('mesh', 'splat')),
    x        REAL NOT NULL,
    z        REAL NOT NULL,
    width    REAL NOT NULL,
    depth    REAL NOT NULL,
    height   REAL NOT NULL,
    angle    REAL NOT NULL,
    PRIMARY KEY (place_id, kind)
);

CREATE INDEX piece_boxes_room ON piece_boxes (room_id, kind);

-- A room's scan of a kind kept anew, or taken away: the boxes in the old one go.
CREATE TRIGGER piece_boxes_scan_kept AFTER UPDATE OF original ON place_models
BEGIN
    DELETE FROM piece_boxes WHERE room_id = NEW.place_id AND kind = NEW.kind;
END;

CREATE TRIGGER piece_boxes_scan_removed AFTER DELETE ON place_models
BEGIN
    DELETE FROM piece_boxes WHERE room_id = OLD.place_id AND kind = OLD.kind;
END;

-- A piece moved or turned by hand: the way its width runs on the plan, in
-- radians. Without one, it faces as its room's scan has it, or with its back
-- to the nearest wall.
CREATE TABLE piece_turns (
    place_id TEXT PRIMARY KEY REFERENCES places (id) ON DELETE CASCADE,
    turn     REAL NOT NULL
);
