CREATE TABLE `quality_nonconformities` (
	`id` text PRIMARY KEY NOT NULL,
	`ncr_no` text NOT NULL,
	`inspection_id` text NOT NULL,
	`source_release_id` text NOT NULL,
	`product_name` text NOT NULL,
	`lot_number` text DEFAULT '' NOT NULL,
	`source_type` text DEFAULT '' NOT NULL,
	`unit` text DEFAULT 'عدد' NOT NULL,
	`rejected_qty` real DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'awaiting_disposition' NOT NULL,
	`disposition` text DEFAULT '' NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`assigned_to_user_id` text DEFAULT '' NOT NULL,
	`assigned_to_name` text DEFAULT '' NOT NULL,
	`due_date` text DEFAULT '' NOT NULL,
	`disposition_notes` text DEFAULT '' NOT NULL,
	`followup_release_id` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`closed_by_name` text DEFAULT '' NOT NULL,
	`closed_at` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quality_nonconformities_ncr_no_unique` ON `quality_nonconformities` (`ncr_no`);--> statement-breakpoint
CREATE INDEX `idx_quality_ncr_status_created` ON `quality_nonconformities` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_quality_ncr_release` ON `quality_nonconformities` (`source_release_id`);--> statement-breakpoint
CREATE INDEX `idx_quality_ncr_followup_release` ON `quality_nonconformities` (`followup_release_id`);--> statement-breakpoint
CREATE TABLE `quality_nonconformity_history` (
	`id` text PRIMARY KEY NOT NULL,
	`ncr_id` text NOT NULL,
	`action` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_quality_ncr_history_ncr_created` ON `quality_nonconformity_history` (`ncr_id`,`created_at`);