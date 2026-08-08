CREATE TABLE `warehouse_transfers` (
	`id` text PRIMARY KEY NOT NULL,
	`transfer_no` text NOT NULL,
	`status` text DEFAULT 'requested' NOT NULL,
	`source_warehouse_id` text NOT NULL,
	`target_warehouse_id` text NOT NULL,
	`item_id` text NOT NULL,
	`item_name` text NOT NULL,
	`unit` text NOT NULL,
	`quantity` real NOT NULL,
	`lot_number` text DEFAULT '' NOT NULL,
	`supplier` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`requested_by_user_id` text NOT NULL,
	`requested_by_name` text NOT NULL,
	`dispatched_by_user_id` text DEFAULT '' NOT NULL,
	`dispatched_by_name` text DEFAULT '' NOT NULL,
	`received_by_user_id` text DEFAULT '' NOT NULL,
	`received_by_name` text DEFAULT '' NOT NULL,
	`requested_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`dispatched_at` text DEFAULT '' NOT NULL,
	`received_at` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `warehouse_transfers_transfer_no_unique` ON `warehouse_transfers` (`transfer_no`);--> statement-breakpoint
CREATE INDEX `idx_warehouse_transfers_status_created` ON `warehouse_transfers` (`status`,`requested_at`);