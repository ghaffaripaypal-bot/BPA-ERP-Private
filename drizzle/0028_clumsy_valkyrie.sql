CREATE TABLE `monthly_closing_history` (
	`id` text PRIMARY KEY NOT NULL,
	`closing_id` text NOT NULL,
	`action` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_monthly_closing_history_closing` ON `monthly_closing_history` (`closing_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `monthly_closings` (
	`id` text PRIMARY KEY NOT NULL,
	`close_no` text NOT NULL,
	`plan_month` text NOT NULL,
	`status` text DEFAULT 'closed' NOT NULL,
	`snapshot_json` text DEFAULT '{}' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`variance_notes` text DEFAULT '' NOT NULL,
	`closed_by_user_id` text NOT NULL,
	`closed_by_name` text NOT NULL,
	`closed_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`reopened_by_name` text DEFAULT '' NOT NULL,
	`reopened_at` text DEFAULT '' NOT NULL,
	`reopen_reason` text DEFAULT '' NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `monthly_closings_close_no_unique` ON `monthly_closings` (`close_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `monthly_closings_plan_month_unique` ON `monthly_closings` (`plan_month`);--> statement-breakpoint
CREATE INDEX `idx_monthly_closings_status_month` ON `monthly_closings` (`status`,`plan_month`);