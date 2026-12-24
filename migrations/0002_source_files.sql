-- The larger parts of an import: the file as it came, and the readings taken from it. Kept apart from
-- `sources` so that loading the log never reads them.

CREATE TABLE source_files (
  source_id TEXT NOT NULL REFERENCES sources (id) ON DELETE CASCADE,
  -- 'original' or 'series'.
  name TEXT NOT NULL,
  -- D1 holds at most 2 MB in a row, so a large file takes several. Counted from 0.
  part INTEGER NOT NULL,
  -- Compressed with gzip, as base64 text. D1 hands binary data to a Worker as a list of numbers, which
  -- costs far more time to pass on than the space that text wastes.
  data TEXT NOT NULL,
  PRIMARY KEY (source_id, name, part)
) STRICT;
