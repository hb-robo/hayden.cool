-- Overwatch tracker, phase 1. Dates are ISO 'YYYY-MM-DD' text, checked with
-- `x IS date(x)`: date() returns NULL for other formats, and a CHECK that
-- evaluates to NULL passes, so `=` would let them through.

CREATE TABLE heroes (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('Tank', 'Damage', 'Support'))
);

CREATE TABLE maps (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  mode_type TEXT NOT NULL
    CHECK (mode_type IN ('Push', 'Hybrid', 'Flashpoint', 'Escort', 'Control'))
);

CREATE TABLE seasons (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  starts_on TEXT NOT NULL CHECK (starts_on IS date(starts_on)),
  ends_on TEXT NOT NULL CHECK (ends_on IS date(ends_on)),
  CHECK (starts_on <= ends_on)
);

-- Scope: a hero, a role, or neither (all heroes). Never both.
CREATE TABLE practice_items (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL UNIQUE,
  hero_id INTEGER REFERENCES heroes (id),
  role TEXT CHECK (role IN ('Tank', 'Damage', 'Support')),
  success_def TEXT,
  failure_def TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('increase', 'decrease')),
  goal_pct INTEGER NOT NULL CHECK (goal_pct BETWEEN 1 AND 100),
  min_attempts INTEGER NOT NULL DEFAULT 10 CHECK (min_attempts > 0),
  status TEXT NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'complete')),
  CHECK (hero_id IS NULL OR role IS NULL)
);

-- One focus per match: the focus is columns here, not a child table, so a
-- second one can't be stored. Either all focus columns are empty, or the
-- item and both counts are set with correct <= total.
CREATE TABLE matches (
  id INTEGER PRIMARY KEY,
  played_on TEXT NOT NULL CHECK (played_on IS date(played_on)),
  map_id INTEGER NOT NULL REFERENCES maps (id),
  queue TEXT NOT NULL CHECK (queue IN ('comp_5v5', 'comp_6v6', 'qp')),
  stack_size INTEGER NOT NULL DEFAULT 1 CHECK (stack_size BETWEEN 1 AND 6),
  main_hero_id INTEGER NOT NULL REFERENCES heroes (id),
  result TEXT CHECK (result IN ('W', 'L', 'D')),
  note TEXT,
  focus_item_id INTEGER REFERENCES practice_items (id),
  focus_correct INTEGER,
  focus_total INTEGER,
  focus_note TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (
    (focus_item_id IS NULL AND focus_correct IS NULL
      AND focus_total IS NULL AND focus_note IS NULL)
    OR
    (focus_item_id IS NOT NULL AND focus_correct IS NOT NULL
      AND focus_total IS NOT NULL
      AND focus_correct >= 0 AND focus_correct <= focus_total)
  )
);

CREATE INDEX matches_played_on_idx ON matches (played_on DESC, id DESC);
CREATE INDEX matches_focus_item_idx ON matches (focus_item_id, played_on);
