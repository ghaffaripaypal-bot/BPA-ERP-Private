ALTER TABLE `module_records` ADD `performance_min_per_hour` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `module_records` ADD `performance_max_per_hour` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `module_records` ADD `performance_state` text DEFAULT 'not_applicable' NOT NULL;--> statement-breakpoint
ALTER TABLE `module_records` ADD `supervisor_review_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `module_records` ADD `supervisor_review_at` text DEFAULT '' NOT NULL;