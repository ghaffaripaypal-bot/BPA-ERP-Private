CREATE TABLE `inventory_count_history` (
	`id` text PRIMARY KEY NOT NULL,
	`count_id` text NOT NULL,
	`action` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_inventory_count_history_count` ON `inventory_count_history` (`count_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `inventory_count_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`count_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`item_name` text NOT NULL,
	`barcode` text DEFAULT '' NOT NULL,
	`lot_number` text DEFAULT '' NOT NULL,
	`unit` text NOT NULL,
	`system_qty` real DEFAULT 0 NOT NULL,
	`actual_qty` real,
	`variance_qty` real DEFAULT 0 NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`counted_by_user_id` text DEFAULT '' NOT NULL,
	`counted_by_name` text DEFAULT '' NOT NULL,
	`counted_at` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_inventory_count_lines_count` ON `inventory_count_lines` (`count_id`,`item_name`);--> statement-breakpoint
CREATE TABLE `inventory_counts` (
	`id` text PRIMARY KEY NOT NULL,
	`count_no` text NOT NULL,
	`warehouse_id` text NOT NULL,
	`warehouse_name` text NOT NULL,
	`count_date` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`approval_comment` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`submitted_by_name` text DEFAULT '' NOT NULL,
	`submitted_at` text DEFAULT '' NOT NULL,
	`approved_by_name` text DEFAULT '' NOT NULL,
	`approved_at` text DEFAULT '' NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inventory_counts_count_no_unique` ON `inventory_counts` (`count_no`);--> statement-breakpoint
CREATE INDEX `idx_inventory_counts_warehouse_status` ON `inventory_counts` (`warehouse_id`,`status`,`count_date`);