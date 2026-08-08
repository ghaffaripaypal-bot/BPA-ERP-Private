CREATE TABLE `inventory_items` (
	`id` text PRIMARY KEY NOT NULL,
	`warehouse_id` text NOT NULL,
	`item_name` text NOT NULL,
	`item_category` text DEFAULT '' NOT NULL,
	`unit` text DEFAULT 'عدد' NOT NULL,
	`supplier` text DEFAULT '' NOT NULL,
	`lot_number` text DEFAULT '' NOT NULL,
	`current_qty` real DEFAULT 0 NOT NULL,
	`min_qty` real DEFAULT 0 NOT NULL,
	`last_movement_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_inventory_items_warehouse_lot` ON `inventory_items` (`warehouse_id`,`item_name`,`lot_number`);--> statement-breakpoint
CREATE TABLE `inventory_movements` (
	`id` text PRIMARY KEY NOT NULL,
	`movement_type` text NOT NULL,
	`warehouse_id` text NOT NULL,
	`item_id` text DEFAULT '' NOT NULL,
	`item_name` text NOT NULL,
	`unit` text NOT NULL,
	`quantity` real NOT NULL,
	`supplier` text DEFAULT '' NOT NULL,
	`lot_number` text DEFAULT '' NOT NULL,
	`movement_date` text NOT NULL,
	`requester_user_id` text DEFAULT '' NOT NULL,
	`requester_name` text DEFAULT '' NOT NULL,
	`deliverer_user_id` text DEFAULT '' NOT NULL,
	`deliverer_name` text DEFAULT '' NOT NULL,
	`keeper_user_id` text DEFAULT '' NOT NULL,
	`keeper_name` text DEFAULT '' NOT NULL,
	`reference_no` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_inventory_movements_warehouse_created` ON `inventory_movements` (`warehouse_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `warehouses` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`warehouse_type` text DEFAULT 'general' NOT NULL,
	`keeper_user_id` text DEFAULT '' NOT NULL,
	`keeper_name` text DEFAULT '' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_by_user_id` text DEFAULT 'system' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `warehouses_code_unique` ON `warehouses` (`code`);