-- Descriptive fields live in the JSON `data` columns, checked by the schemas in src/core before they
-- are written. A new optional field then needs no migration. See docs/data-model.md.

CREATE TABLE sites (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL CHECK (json_valid(data)),
  version INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TABLE dives (
  id TEXT PRIMARY KEY,
  -- What was typed in Bottom Time. Imported values stay in `sources`.
  data TEXT NOT NULL CHECK (json_valid(data)),
  site_id TEXT REFERENCES sites (id) ON DELETE SET NULL,
  -- Goes up by one on every change, so an edit made from an old copy can be refused.
  version INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE INDEX dives_site ON dives (site_id);

CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  dive_id TEXT NOT NULL REFERENCES dives (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('suunto', 'ssi')),
  -- Identifies the dive within its source, so importing it again finds the same row.
  external_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data)),
  UNIQUE (kind, external_id)
) STRICT;

CREATE INDEX sources_dive ON sources (dive_id);
