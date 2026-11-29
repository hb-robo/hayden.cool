-- An item's state (learning, scheduled, due) is computed from its games by
-- src/ow/schedule.js, and the learning minimum is a constant there (5 games
-- over 2 play days), so neither stored column is used any more.
ALTER TABLE practice_items DROP COLUMN status;
ALTER TABLE practice_items DROP COLUMN min_attempts;
