-- Phase 2: the one-time review of old notes. Adds a column; nothing
-- existing is changed. A game's note stays as written; this records that
-- it's been turned into cards (or judged to have none).
ALTER TABLE matches ADD COLUMN note_reviewed_at INTEGER;
