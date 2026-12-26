-- What belongs to the whole log and not to one dive, each a JSON document of its own. So far only 'places': the
-- names that the diver gave places, and which recorded places are in each.

CREATE TABLE documents (
  name TEXT PRIMARY KEY,
  data TEXT NOT NULL CHECK (json_valid(data)),
  -- Goes up by one on every change, so a change made from an old copy can be refused. 0 stands for not there yet.
  version INTEGER NOT NULL DEFAULT 1
) STRICT;
