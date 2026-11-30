-- Phase 2: lessons as cards, scheduled like practice items. New tables only;
-- nothing existing is changed.

-- A card belongs to the hero it was written for, and is about a map, an
-- enemy hero (a matchup), or neither (general). The CHECK keeps the kind
-- and its target consistent.
CREATE TABLE cards (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('map', 'matchup', 'general')),
  hero_id INTEGER NOT NULL REFERENCES heroes (id),
  map_id INTEGER REFERENCES maps (id),
  vs_hero_id INTEGER REFERENCES heroes (id),
  body TEXT NOT NULL CHECK (trim(body) != ''),
  -- The game it was written after; kept as history, cleared if that game is deleted.
  source_match_id INTEGER REFERENCES matches (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (
    (kind = 'map' AND map_id IS NOT NULL AND vs_hero_id IS NULL)
    OR (kind = 'matchup' AND vs_hero_id IS NOT NULL AND map_id IS NULL)
    OR (kind = 'general' AND map_id IS NULL AND vs_hero_id IS NULL)
  )
);

CREATE INDEX cards_hero_idx ON cards (hero_id, kind);

-- A card's grade in one game: applied, partly, missed, didn't come up (na),
-- or "again" (the lesson came up as new again: counts as a miss). At most
-- one per card per game; deleting a game or a card removes its reviews.
CREATE TABLE card_reviews (
  card_id INTEGER NOT NULL REFERENCES cards (id) ON DELETE CASCADE,
  match_id INTEGER NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  grade TEXT NOT NULL CHECK (grade IN ('applied', 'partly', 'missed', 'na', 'again')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (card_id, match_id)
);

CREATE INDEX card_reviews_match_idx ON card_reviews (match_id);

-- The enemy heroes faced in a game (the log form's optional "vs" field).
CREATE TABLE match_opponents (
  match_id INTEGER NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  hero_id INTEGER NOT NULL REFERENCES heroes (id),
  PRIMARY KEY (match_id, hero_id)
);
