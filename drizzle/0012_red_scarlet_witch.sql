ALTER TABLE `production_plans` ADD `bom_revision_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `production_plans` ADD `bom_revision_no` integer DEFAULT 0 NOT NULL;