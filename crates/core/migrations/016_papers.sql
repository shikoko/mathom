-- Papers: passports, contracts, policies, certificates, manuals and receipts,
-- kept as a PDF or as photos of their pages. Each can say where its paper
-- original is kept, the item it's for and the renewal that follows its end
-- date. The files live on disk under files/papers/<paper>/; `path` is
-- relative to the data folder and always uses forward slashes.

CREATE TABLE papers (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL CHECK (length(trim(title)) > 0),
    -- What sort of paper it is, as PaperKind writes it. Not listed in a
    -- CHECK, for the same reason as a renewal's kind.
    kind       TEXT NOT NULL,
    -- Who it's for, who issued it, and its number.
    for_whom   TEXT,
    issuer     TEXT,
    number     TEXT,
    -- The day it's dated and the day it ends, 'YYYY-MM-DD'.
    dated      TEXT,
    ends       TEXT,
    -- Where the paper original is kept, and a word on the spot, like "blue
    -- folder".
    place_id   TEXT REFERENCES places (id) ON DELETE SET NULL,
    kept_note  TEXT,
    item_id    TEXT REFERENCES items (id) ON DELETE SET NULL,
    renewal_id TEXT REFERENCES renewals (id) ON DELETE SET NULL,
    note       TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX papers_item ON papers (item_id);
CREATE INDEX papers_renewal ON papers (renewal_id);

-- A paper's files: one PDF, or a photo of each page. `pages` is how many
-- pages it has once its words are read, and `read_by` how they were read:
-- 'pdf' from the file's own text. Both null until then.
CREATE TABLE paper_files (
    id         TEXT PRIMARY KEY,
    paper_id   TEXT NOT NULL REFERENCES papers (id) ON DELETE CASCADE,
    file_name  TEXT NOT NULL,
    path       TEXT NOT NULL,
    mime       TEXT,
    size       INTEGER NOT NULL,
    position   INTEGER NOT NULL DEFAULT 0,
    pages      INTEGER CHECK (pages IS NULL OR pages >= 0),
    read_by    TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX paper_files_paper ON paper_files (paper_id, position);

-- Words to find papers by, kept in step by the application: a row with each
-- paper's title and details (page 0, no file), and a row for each page read,
-- with the words on it.
CREATE VIRTUAL TABLE paper_search USING fts5 (
    paper_id UNINDEXED,
    file_id UNINDEXED,
    page UNINDEXED,
    title,
    details,
    body,
    tokenize = 'unicode61 remove_diacritics 2'
);

-- Drop deleted words from the index straight away, like the items' index.
INSERT INTO paper_search (paper_search, rank) VALUES ('secure-delete', 1);
