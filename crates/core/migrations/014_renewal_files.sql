-- Files kept with a renewal, like the policy, a scan of the passport or the
-- last service report. The bytes live on disk under files/renewals/<renewal>/;
-- `path` is relative to the data folder and always uses forward slashes. A
-- warranty kept on its item keeps its files on the item, as attachments.

CREATE TABLE renewal_files (
    id         TEXT PRIMARY KEY,
    renewal_id TEXT NOT NULL REFERENCES renewals (id) ON DELETE CASCADE,
    label      TEXT,
    file_name  TEXT NOT NULL,
    path       TEXT NOT NULL,
    mime       TEXT,
    size       INTEGER NOT NULL,
    position   INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX renewal_files_renewal ON renewal_files (renewal_id, position);
