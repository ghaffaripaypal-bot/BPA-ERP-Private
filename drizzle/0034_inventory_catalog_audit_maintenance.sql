CREATE TABLE `inventory_catalog` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text DEFAULT '' NOT NULL,
	`name` text NOT NULL,
	`category` text DEFAULT '' NOT NULL,
	`base_unit` text DEFAULT 'عدد' NOT NULL,
	`barcode` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_by_user_id` text DEFAULT 'system' NOT NULL,
	`created_by_name` text DEFAULT 'سیستم' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_inventory_catalog_code` ON `inventory_catalog` (`code`);
--> statement-breakpoint
CREATE UNIQUE INDEX `inventory_catalog_name_unique` ON `inventory_catalog` (`name`);
--> statement-breakpoint
CREATE INDEX `idx_inventory_catalog_active_name` ON `inventory_catalog` (`is_active`,`name`);
--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `catalog_item_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE INDEX `idx_inventory_items_catalog_warehouse` ON `inventory_items` (`catalog_item_id`,`warehouse_id`);
--> statement-breakpoint
CREATE TABLE `stock_reservations` (
	`id` text PRIMARY KEY NOT NULL,
	`warehouse_id` text NOT NULL,
	`catalog_item_id` text DEFAULT '' NOT NULL,
	`item_name` text NOT NULL,
	`source_type` text NOT NULL,
	`source_id` text NOT NULL,
	`source_line_id` text NOT NULL,
	`quantity` real NOT NULL,
	`fulfilled_qty` real DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`needed_date` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_stock_reservations_item_status` ON `stock_reservations` (`warehouse_id`,`item_name`,`status`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_stock_reservations_source_line` ON `stock_reservations` (`source_type`,`source_line_id`);
--> statement-breakpoint
CREATE TABLE `audit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`area` text NOT NULL,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text DEFAULT '' NOT NULL,
	`summary` text NOT NULL,
	`before_data` text DEFAULT '{}' NOT NULL,
	`after_data` text DEFAULT '{}' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_audit_events_area_created` ON `audit_events` (`area`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_audit_events_entity_created` ON `audit_events` (`entity_type`,`entity_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE `maintenance_reset_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`requested_by_user_id` text NOT NULL,
	`expires_at` text NOT NULL,
	`used_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `maintenance_reset_tokens_token_hash_unique` ON `maintenance_reset_tokens` (`token_hash`);
