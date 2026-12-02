-- Every record from every device. Never edited: corrections are new rows.
CREATE TABLE IF NOT EXISTS records (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,  -- arrival order in the cloud; devices pull "everything after seq N"
  id TEXT NOT NULL UNIQUE,                -- the record's own id (scans use a hash of the QR text)
  t INTEGER NOT NULL,                     -- when it was made (ms)
  dev TEXT NOT NULL,                      -- device that made it
  ev TEXT NOT NULL DEFAULT '',            -- event name
  rep TEXT NOT NULL DEFAULT '',           -- ids it replaces, space-separated
  del INTEGER NOT NULL DEFAULT 0,         -- 1 = deletes the entry
  v TEXT NOT NULL,                        -- field values as JSON
  received INTEGER NOT NULL               -- when the cloud got it (ms)
);
CREATE INDEX IF NOT EXISTS records_ev ON records(ev);
-- Small settings: team password, form columns, picklists.
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
