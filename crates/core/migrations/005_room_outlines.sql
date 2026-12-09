-- Rooms that aren't rectangles keep their corners, in order around the room,
-- as a JSON array of [x, y] pairs in plan units, like [[0,0],[280,0],[280,140]].
-- plan_x, plan_y, plan_w and plan_h still hold the box around them, so
-- anything that only needs the room's extent can keep reading those. NULL is
-- a plain rectangle.
ALTER TABLE places ADD COLUMN plan_outline TEXT;
