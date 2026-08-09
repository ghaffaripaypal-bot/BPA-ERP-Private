CREATE TABLE `purchase_request_history` (
	`id` text PRIMARY KEY NOT NULL,
	`purchase_request_id` text NOT NULL,
	`request_no` text NOT NULL,
	`action` text NOT NULL,
	`comment` text DEFAULT '' NOT NULL,
	`before_data` text DEFAULT '{}' NOT NULL,
	`after_data` text DEFAULT '{}' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_purchase_history_request_created` ON `purchase_request_history` (`purchase_request_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `quality_releases` (
	`id` text PRIMARY KEY NOT NULL,
	`release_no` text NOT NULL,
	`source_type` text NOT NULL,
	`source_record_id` text NOT NULL,
	`target_warehouse_id` text NOT NULL,
	`item_name` text NOT NULL,
	`unit` text DEFAULT 'عدد' NOT NULL,
	`quantity` real NOT NULL,
	`lot_number` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'pending_qc' NOT NULL,
	`qc_by_user_id` text DEFAULT '' NOT NULL,
	`qc_by_name` text DEFAULT '' NOT NULL,
	`qc_comment` text DEFAULT '' NOT NULL,
	`qc_at` text DEFAULT '' NOT NULL,
	`received_by_user_id` text DEFAULT '' NOT NULL,
	`received_by_name` text DEFAULT '' NOT NULL,
	`received_at` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quality_releases_release_no_unique` ON `quality_releases` (`release_no`);--> statement-breakpoint
CREATE INDEX `idx_quality_releases_status_created` ON `quality_releases` (`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `user_notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`dedupe_key` text NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`target_view` text DEFAULT 'dashboard' NOT NULL,
	`is_read` integer DEFAULT false NOT NULL,
	`read_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_notifications_dedupe_key_unique` ON `user_notifications` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `idx_user_notifications_user_created` ON `user_notifications` (`user_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `warehouse_transfers` ADD `qc_status` text DEFAULT 'not_required' NOT NULL;--> statement-breakpoint
ALTER TABLE `warehouse_transfers` ADD `qc_by_user_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `warehouse_transfers` ADD `qc_by_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `warehouse_transfers` ADD `qc_comment` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `warehouse_transfers` ADD `qc_at` text DEFAULT '' NOT NULL;
