CREATE TABLE IF NOT EXISTS bom_revision_display_labels (
 bom_revision_id TEXT PRIMARY KEY NOT NULL REFERENCES bom_revisions(id) ON DELETE CASCADE,
 display_name TEXT NOT NULL,
 display_notes TEXT NOT NULL DEFAULT '',
 revision INTEGER NOT NULL CHECK(revision>0),
 updated_by_user_id TEXT NOT NULL,
 updated_by_name TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
