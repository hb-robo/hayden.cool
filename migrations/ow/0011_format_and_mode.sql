-- Queue becomes two things: the format (5v5 role queue, 6v6 open queue,
-- 6v6 role queue) and whether the game was competitive or quick play.
-- Existing games map 1:1: comp_5v5 → 5v5 role, comp_6v6 → 6v6 open, both
-- competitive (there are no qp games yet; one would become 5v5 role, quick
-- play). No table rebuild: two columns are added, filled, and the old one
-- dropped, so nothing that references matches is touched.

ALTER TABLE matches ADD COLUMN format TEXT NOT NULL DEFAULT '5v5_role'
  CHECK (format IN ('5v5_role', '6v6_open', '6v6_role'));
ALTER TABLE matches ADD COLUMN competitive INTEGER NOT NULL DEFAULT 1
  CHECK (competitive IN (0, 1));

UPDATE matches SET
  format = CASE queue WHEN 'comp_6v6' THEN '6v6_open' ELSE '5v5_role' END,
  competitive = (queue != 'qp');

ALTER TABLE matches DROP COLUMN queue;
