-- What AI apps changed through `mathom mcp`, once Changes is on in
-- Settings: things added, moved or edited, and renewals added. Each keeps
-- what it replaced, so it can be shown and undone.

CREATE TABLE ai_changes (
    id         TEXT PRIMARY KEY,
    -- The AI app, as it names itself, like "Claude" or "Cursor".
    app        TEXT NOT NULL,
    -- Changes an app made close together, undone together.
    batch      TEXT NOT NULL,
    -- add_item, move_item, edit_item or add_renewal.
    kind       TEXT NOT NULL,
    -- The item or renewal it made or changed.
    target_id  TEXT NOT NULL,
    -- Its name, as the change left it.
    name       TEXT NOT NULL,
    -- The app's reason, in its own words.
    why        TEXT NOT NULL,
    -- What changed: JSON [{"label", "before", "after"}], for showing.
    fields     TEXT NOT NULL,
    -- Where the thing is after the change, or the renewal is kept, and
    -- where a moved or edited thing was before: for showing on the house.
    place_id     TEXT,
    was_place_id TEXT,
    -- The item as it was before, as JSON, for undoing an edit or a move.
    before     TEXT,
    -- When the change left the item or renewal, to tell whether it has been
    -- changed since; undo leaves later edits alone.
    stamp      TEXT NOT NULL,
    -- When the item was last changed before this one. Undo puts it back, so
    -- an earlier change to the same item can still be undone after.
    was_stamp  TEXT,
    state      TEXT NOT NULL CHECK (state IN ('made', 'undone')),
    made_at    TEXT NOT NULL,
    undone_at  TEXT
);

CREATE INDEX ai_changes_made_at ON ai_changes (made_at);
CREATE INDEX ai_changes_target ON ai_changes (target_id);
