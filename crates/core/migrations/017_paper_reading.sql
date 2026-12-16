-- What the assistant read off a paper: a line or two on what it is, the
-- facts worth having to hand, and which model read it, and when. All null
-- until the assistant has read it.
ALTER TABLE papers ADD COLUMN summary TEXT;
-- The facts as a JSON list of {label, value, fileId, page, spot}, in order:
-- the page they're on (counted from 1) and, on a photo of a page, where.
ALTER TABLE papers ADD COLUMN facts TEXT;
ALTER TABLE papers ADD COLUMN read_with TEXT;
ALTER TABLE papers ADD COLUMN read_at TEXT;
