-- Season dates are inclusive on both ends, so a season ends the day before
-- the next one starts. The sheet had each boundary day in two seasons.
UPDATE seasons SET ends_on = '2026-06-15' WHERE name = '2026 Season 2';
UPDATE seasons SET ends_on = '2026-08-10' WHERE name = '2026 Season 3';
UPDATE seasons SET ends_on = '2026-10-05' WHERE name = '2026 Season 4';

-- A CHECK can't look at other rows, so overlaps are refused by triggers.
CREATE TRIGGER seasons_no_overlap_insert
BEFORE INSERT ON seasons
WHEN EXISTS (
  SELECT 1 FROM seasons
  WHERE NEW.starts_on <= ends_on AND starts_on <= NEW.ends_on
)
BEGIN
  SELECT RAISE(ABORT, 'season overlaps another season');
END;

CREATE TRIGGER seasons_no_overlap_update
BEFORE UPDATE OF starts_on, ends_on ON seasons
WHEN EXISTS (
  SELECT 1 FROM seasons
  WHERE id != NEW.id AND NEW.starts_on <= ends_on AND starts_on <= NEW.ends_on
)
BEGIN
  SELECT RAISE(ABORT, 'season overlaps another season');
END;
