CREATE TABLE `app_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_app_sessions_expiry` ON `app_sessions` (`expires_at`);--> statement-breakpoint
ALTER TABLE `factory_users` ADD `pin_hash` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `workflow_records` ADD `color_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `workflow_records` ADD `inspection_details` text DEFAULT '[]' NOT NULL;