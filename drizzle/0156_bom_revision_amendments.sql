CREATE TABLE IF NOT EXISTS bom_revision_display_labels (
 bom_revision_id TEXT PRIMARY KEY NOT NULL REFERENCES bom_revisions(id) ON DELETE CASCADE,
 display_name TEXT NOT NULL,
 display_notes TEXT NOT NULL DEFAULT '',
 revision INTEGER NOT NULL CHECK(revision>0),
 updated_by_user_id TEXT NOT NULL,
 updated_by_name TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS bom_revision_amendments (
  revision_id TEXT PRIMARY KEY NOT NULL REFERENCES bom_revisions(id) ON DELETE CASCADE,
  source_revision_id TEXT NOT NULL REFERENCES bom_revisions(id),
  change_reason TEXT NOT NULL,
  content_version INTEGER NOT NULL DEFAULT 0,
  published_at TEXT,
  CHECK (revision_id <> source_revision_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS bom_revision_amendments_open
ON bom_revision_amendments(source_revision_id) WHERE published_at IS NULL;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_amendment_line_insert AFTER INSERT ON bom_lines
BEGIN
  UPDATE bom_revision_amendments SET content_version=content_version+1
  WHERE revision_id=NEW.bom_revision_id AND published_at IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_amendment_line_update AFTER UPDATE ON bom_lines
BEGIN
  UPDATE bom_revision_amendments SET content_version=content_version+1
  WHERE revision_id=NEW.bom_revision_id AND published_at IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_amendment_line_delete AFTER DELETE ON bom_lines
BEGIN
  UPDATE bom_revision_amendments SET content_version=content_version+1
  WHERE revision_id=OLD.bom_revision_id AND published_at IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_amendment_title AFTER UPDATE OF bom_name,source_name,notes ON bom_revisions
BEGIN
  UPDATE bom_revision_amendments SET content_version=content_version+1
  WHERE revision_id=NEW.id AND published_at IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_amendment_label_insert AFTER INSERT ON bom_revision_display_labels
BEGIN
  UPDATE bom_revision_amendments SET content_version=content_version+1
  WHERE revision_id=NEW.bom_revision_id AND published_at IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS bom_amendment_label_update AFTER UPDATE ON bom_revision_display_labels
BEGIN
  UPDATE bom_revision_amendments SET content_version=content_version+1
  WHERE revision_id=NEW.bom_revision_id AND published_at IS NULL;
END;
