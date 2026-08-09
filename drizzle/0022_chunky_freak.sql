CREATE TABLE `cleanroom_material_request_history` (
	`id` text PRIMARY KEY NOT NULL,
	`request_id` text NOT NULL,
	`action` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_cleanroom_request_history_request` ON `cleanroom_material_request_history` (`request_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `cleanroom_material_request_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`request_id` text NOT NULL,
	`bom_line_id` text NOT NULL,
	`section` text DEFAULT '' NOT NULL,
	`item_name` text NOT NULL,
	`item_code` text DEFAULT '' NOT NULL,
	`unit` text NOT NULL,
	`per_product_qty` real DEFAULT 0 NOT NULL,
	`requested_qty` real NOT NULL,
	`delivered_qty` real DEFAULT 0 NOT NULL,
	`inventory_item_id` text DEFAULT '' NOT NULL,
	`lot_number` text DEFAULT '' NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_cleanroom_request_lines_request` ON `cleanroom_material_request_lines` (`request_id`);--> statement-breakpoint
CREATE TABLE `cleanroom_material_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`request_no` text NOT NULL,
	`production_order_id` text NOT NULL,
	`order_code` text NOT NULL,
	`product_name` text NOT NULL,
	`bom_revision_id` text NOT NULL,
	`bom_revision_no` integer NOT NULL,
	`cleanroom_warehouse_id` text NOT NULL,
	`status` text DEFAULT 'requested' NOT NULL,
	`needed_date` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`requested_by_user_id` text NOT NULL,
	`requested_by_name` text NOT NULL,
	`completed_by_user_id` text DEFAULT '' NOT NULL,
	`completed_by_name` text DEFAULT '' NOT NULL,
	`completed_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cleanroom_material_requests_request_no_unique` ON `cleanroom_material_requests` (`request_no`);--> statement-breakpoint
CREATE INDEX `idx_cleanroom_requests_status_created` ON `cleanroom_material_requests` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_cleanroom_requests_order` ON `cleanroom_material_requests` (`production_order_id`);