-- Photos on dives. The pictures are in R2, two for each: `STORED/small` and `STORED/large`. This is what is
-- known of them.

CREATE TABLE photos (
  -- Where its pictures are. Each try at saving a photo has a place of its own, so that none can undo another.
  stored TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  -- The dive it was added to. That dive can be part of another now, so this names no row for certain.
  dive_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data)),
  -- Of both pictures together.
  bytes INTEGER NOT NULL,
  -- Empty while the photo is in the log. Otherwise when its pictures may be cleared away, in seconds since 1970: at
  -- once if it was deleted, later if it is still being saved. Until then it still counts as stored.
  gone INTEGER
) STRICT;

-- A photo is in the log once.
CREATE UNIQUE INDEX photos_id ON photos (id) WHERE gone IS NULL;
CREATE INDEX photos_dive ON photos (dive_id);
CREATE INDEX photos_gone ON photos (gone) WHERE gone IS NOT NULL;

-- What photos use, kept so that nobody has to add it up: 'bytes' for all that is stored, and one for each day,
-- such as '2026-12-31', for how many were sent.
CREATE TABLE photo_use (
  name TEXT PRIMARY KEY,
  amount INTEGER NOT NULL
) STRICT;

INSERT INTO photo_use (name, amount) VALUES ('bytes', 0);
