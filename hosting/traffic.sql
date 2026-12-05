CREATE TABLE IF NOT EXISTS daily (
  day TEXT PRIMARY KEY,
  browsers INTEGER NOT NULL,
  views INTEGER NOT NULL,
  google INTEGER NOT NULL,
  bing INTEGER NOT NULL
);

-- The previous immutable Pages deployment can only read the legacy daily table.
CREATE TABLE IF NOT EXISTS totals (
  day TEXT PRIMARY KEY,
  browsers INTEGER NOT NULL,
  views INTEGER NOT NULL,
  google INTEGER NOT NULL,
  bing INTEGER NOT NULL
);
INSERT OR IGNORE INTO totals SELECT * FROM daily;

CREATE TABLE IF NOT EXISTS counts (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  views INTEGER NOT NULL,
  PRIMARY KEY (day, kind, label)
);

CREATE TABLE IF NOT EXISTS owner (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  salt TEXT NOT NULL,
  verifier TEXT NOT NULL,
  minute INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0
);
