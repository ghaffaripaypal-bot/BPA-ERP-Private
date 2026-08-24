ALTER TABLE `payroll_entries` ADD `reported_leave_days` real DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `payroll_entries` ADD `reported_leave_minutes` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `payroll_entries` ADD `total_leave_used_text` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `payroll_entries` ADD `performance_fine` real DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `personnel_leaves` (
	`id` text PRIMARY KEY NOT NULL,
	`personnel_id` text NOT NULL,
	`personnel_name` text NOT NULL,
	`leave_type` text NOT NULL,
	`leave_date` text NOT NULL,
	`leave_end_date` text DEFAULT '' NOT NULL,
	`duration_days` integer DEFAULT 1 NOT NULL,
	`covered_dates` text DEFAULT '[]' NOT NULL,
	`start_time` text DEFAULT '' NOT NULL,
	`end_time` text DEFAULT '' NOT NULL,
	`minutes` integer DEFAULT 0 NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'registered' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_personnel_leaves_date_person` ON `personnel_leaves` (`leave_date`,`personnel_id`);
--> statement-breakpoint
CREATE TABLE `payroll_advances` (
	`id` text PRIMARY KEY NOT NULL,
	`advance_no` text NOT NULL,
	`personnel_id` text NOT NULL,
	`personnel_name` text NOT NULL,
	`request_date` text NOT NULL,
	`amount` real NOT NULL,
	`installment_count` integer DEFAULT 1 NOT NULL,
	`installment_amount` real DEFAULT 0 NOT NULL,
	`first_deduction_period` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payroll_advances_advance_no_unique` ON `payroll_advances` (`advance_no`);
--> statement-breakpoint
CREATE INDEX `idx_payroll_advances_person_status` ON `payroll_advances` (`personnel_id`,`status`,`request_date`);
--> statement-breakpoint
CREATE TABLE `payroll_import_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`import_type` text NOT NULL,
	`period_label` text DEFAULT '' NOT NULL,
	`source_file` text NOT NULL,
	`total_rows` integer DEFAULT 0 NOT NULL,
	`matched_rows` integer DEFAULT 0 NOT NULL,
	`unmatched_rows` integer DEFAULT 0 NOT NULL,
	`detail_json` text DEFAULT '[]' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_payroll_import_batches_created` ON `payroll_import_batches` (`created_at`);
