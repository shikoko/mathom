-- Rooms can have a 3D scan too. A room's scan knows the outline its walls
-- make on the floor (a JSON array of [x, y] pairs in metres, round the
-- scan's own middle), how high its ceiling is (metres over its floor), and
-- where it sits on the plan: its middle at at_x, at_y (plan units),
-- turned by `turn`. NULL for a piece of furniture's scan, and for a room's
-- until it's been put on the plan.
ALTER TABLE place_models ADD COLUMN outline TEXT;
ALTER TABLE place_models ADD COLUMN ceiling REAL;
ALTER TABLE place_models ADD COLUMN at_x REAL;
ALTER TABLE place_models ADD COLUMN at_y REAL;
