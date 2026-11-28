-- Namespace the blog's table. D1 is SQLite, which has no schemas, so each
-- section of the site prefixes its tables instead (blog_, ow_, ...).

ALTER TABLE notes RENAME TO blog_notes;

-- RENAME keeps the index but not its name; recreate it under the new prefix.
DROP INDEX IF EXISTS notes_created_at_idx;

CREATE INDEX IF NOT EXISTS blog_notes_created_at_idx
  ON blog_notes (created_at DESC);
