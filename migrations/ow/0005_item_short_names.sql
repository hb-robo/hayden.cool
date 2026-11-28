-- A short label for lists, where full item titles don't fit. Optional;
-- lists fall back to a shortened title. Unique when set (SQLite allows
-- any number of NULLs in a unique index).
ALTER TABLE practice_items ADD COLUMN short_name TEXT
  CHECK (short_name IS NULL OR length(short_name) BETWEEN 1 AND 16);

CREATE UNIQUE INDEX practice_items_short_name_idx ON practice_items (short_name);

-- The items imported from the sheet.
UPDATE practice_items SET short_name = 'swing wide'
  WHERE title = 'Don''t swing wide into open space for no reason.';
UPDATE practice_items SET short_name = 'wave'
  WHERE title = 'Don''t wave into crowds at full HP.';
UPDATE practice_items SET short_name = 'HG/cover'
  WHERE title = 'Path to HG/cover each fight.';
UPDATE practice_items SET short_name = 'cooldowns'
  WHERE title = 'Don''t engage without cooldowns.';
UPDATE practice_items SET short_name = 'carnage'
  WHERE title = 'Don''t Carnage into enemy facing you with block/dodge/stun.';
