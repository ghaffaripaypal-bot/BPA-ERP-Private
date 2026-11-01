-- Persist the columns historically installed by the catalog POST path.
-- The host runner validates and skips an already-present identical column.
ALTER TABLE bom_revisions ADD COLUMN bom_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE bom_lines ADD COLUMN catalog_item_id TEXT NOT NULL DEFAULT '';
