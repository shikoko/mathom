-- The vault: items kept apart from the rest of the library and readable only
-- after unlocking. Nothing about them is stored in the clear. Each item is one
-- sealed record here, and its photos and files are encrypted under vault/ in
-- the data folder.

-- The vault's key, wrapped once for each way of unlocking it: a passphrase,
-- a recovery key, or a secret from the device (like Windows Hello).
CREATE TABLE vault_keys (
    slot       TEXT PRIMARY KEY CHECK (slot IN ('passphrase', 'recovery', 'device')),
    -- Argon2id salt and costs, for what's typed in.
    salt       BLOB,
    cost       TEXT,
    -- The nonce, then the encrypted key.
    wrapped    BLOB NOT NULL,
    created_at TEXT NOT NULL
);

-- One sealed record per item: the nonce, then the encrypted JSON.
CREATE TABLE vault_items (
    id     TEXT PRIMARY KEY,
    sealed BLOB NOT NULL
);

-- Drop deleted words from the search index straight away, so an item moved
-- into the vault leaves nothing searchable behind.
INSERT INTO item_search (item_search, rank) VALUES ('secure-delete', 1);
