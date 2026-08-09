CREATE TABLE `sterile_dispatches` (
	`id` text PRIMARY KEY NOT NULL,
	`dispatch_no` text NOT NULL,
	`warehouse_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`item_name` text NOT NULL,
	`unit` text DEFAULT 'عدد' NOT NULL,
	`quantity` real NOT NULL,
	`lot_number` text NOT NULL,
	`dispatch_date` text NOT NULL,
	`dispatch_time` text DEFAULT '' NOT NULL,
	`destination_name` text NOT NULL,
	`waybill_no` text DEFAULT '' NOT NULL,
	`recipient_name` text NOT NULL,
	`driver_name` text DEFAULT '' NOT NULL,
	`vehicle_plate` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'dispatched_closed' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sterile_dispatches_dispatch_no_unique` ON `sterile_dispatches` (`dispatch_no`);--> statement-breakpoint
CREATE INDEX `idx_sterile_dispatches_date_created` ON `sterile_dispatches` (`dispatch_date`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_sterile_dispatches_item_lot` ON `sterile_dispatches` (`inventory_item_id`,`lot_number`);