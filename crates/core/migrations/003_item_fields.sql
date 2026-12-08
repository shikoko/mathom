-- Fields people add to an item themselves, like "Model" or "Product page",
-- beside the built-in ones (price, dates, serial number and so on).

CREATE TABLE item_fields (
    id       TEXT PRIMARY KEY,
    item_id  TEXT NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    label    TEXT NOT NULL CHECK (length(trim(label)) > 0),
    kind     TEXT NOT NULL CHECK (kind IN ('text', 'number', 'date', 'link')),
    value    TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX item_fields_item ON item_fields (item_id, position);
