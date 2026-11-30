-- A game is complete with a result, counts if it has a focus item, and at
-- least one map or matchup card for it: one written from that game, or one
-- graded in it (any grade, including "again"). General cards don't count.
-- The old "play differently" note no longer counts; it stays as written.
--
-- A generated column only sees its own row, so completeness moves to the
-- view matches_v. No table is rebuilt: since 0008, cards, card_reviews and
-- match_opponents reference matches, and dropping that table would fire
-- their ON DELETE actions. Only the old generated column is dropped.

ALTER TABLE matches DROP COLUMN is_complete;

CREATE INDEX cards_source_match_idx ON cards (source_match_id);

-- Every page reads games through this view.
CREATE VIEW matches_v AS
SELECT
  m.*,
  l.has_lesson,
  (
    (m.focus_item_id IS NULL OR m.focus_total IS NOT NULL)
    AND m.result IS NOT NULL
    AND l.has_lesson
  ) AS is_complete
FROM matches m
JOIN (
  SELECT
    id,
    EXISTS (
      SELECT 1 FROM cards c
      WHERE c.source_match_id = x.id AND c.kind IN ('map', 'matchup')
    )
    OR EXISTS (
      SELECT 1 FROM card_reviews r JOIN cards c ON c.id = r.card_id
      WHERE r.match_id = x.id AND c.kind IN ('map', 'matchup')
    ) AS has_lesson
  FROM matches x
) l ON l.id = m.id;
