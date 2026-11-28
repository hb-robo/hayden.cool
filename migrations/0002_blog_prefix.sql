ALTER TABLE notes RENAME TO blog_notes;

DROP INDEX IF EXISTS notes_created_at_idx;

CREATE INDEX IF NOT EXISTS blog_notes_created_at_idx
  ON blog_notes (created_at DESC);
