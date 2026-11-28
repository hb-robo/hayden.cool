-- Matches can be saved incomplete and filled in later. Complete = a note,
-- plus counts if a focus is set. Game stats use complete matches only;
-- practice-item stats use any match whose focus is counted.
--
-- Two changes to matches: the focus CHECK now also allows an item with no
-- counts yet ("chosen, not counted"), and is_complete is a generated
-- column, so it can't drift from the fields it describes. SQLite can't
-- alter a CHECK, so the table is rebuilt.

CREATE TABLE matches_new (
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
  is_complete INTEGER GENERATED ALWAYS AS (
    coalesce(trim(note), '') != ''
    AND (focus_item_id IS NULL OR focus_total IS NOT NULL)
  ) VIRTUAL,
  CHECK (
    (focus_item_id IS NULL AND focus_correct IS NULL
      AND focus_total IS NULL AND focus_note IS NULL)
    OR
    (focus_item_id IS NOT NULL AND focus_correct IS NULL
      AND focus_total IS NULL)
    OR
    (focus_item_id IS NOT NULL AND focus_correct IS NOT NULL
      AND focus_total IS NOT NULL
      AND focus_correct >= 0 AND focus_correct <= focus_total)
  )
);

INSERT INTO matches_new (
  id, played_on, map_id, queue, stack_size, main_hero_id, result, note,
  focus_item_id, focus_correct, focus_total, focus_note, created_at
)
SELECT
  id, played_on, map_id, queue, stack_size, main_hero_id, result, note,
  focus_item_id, focus_correct, focus_total, focus_note, created_at
FROM matches;

DROP TABLE matches;
ALTER TABLE matches_new RENAME TO matches;

CREATE INDEX matches_played_on_idx ON matches (played_on DESC, id DESC);
CREATE INDEX matches_focus_item_idx ON matches (focus_item_id, played_on);
