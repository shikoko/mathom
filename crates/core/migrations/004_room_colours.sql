-- Rooms can have a colour on the floor plan: the name of one of the app's
-- swatches, like 'teal', or a custom colour as '#rrggbb'. NULL is the
-- theme's own tile colour.
ALTER TABLE places ADD COLUMN color TEXT;
