CREATE TABLE `packaging_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`batch_no` text NOT NULL,
	`source_release_id` text NOT NULL,
	`source_workflow_record_id` text NOT NULL,
	`source_inventory_item_id` text NOT NULL,
	`product_name` text NOT NULL,
	`bom_revision_id` text NOT NULL,
	`bom_revision_no` integer NOT NULL,
	`source_lot` text NOT NULL,
	`final_lot` text NOT NULL,
	`packed_qty` integer NOT NULL,
	`scrap_qty` integer DEFAULT 0 NOT NULL,
	`packaging_date` text NOT NULL,
	`status` text DEFAULT 'pending_final_qc' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `packaging_batches_batch_no_unique` ON `packaging_batches` (`batch_no`);--> statement-breakpoint
CREATE INDEX `idx_packaging_batches_source_created` ON `packaging_batches` (`source_release_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_packaging_batches_status_created` ON `packaging_batches` (`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `packaging_consumptions` (
	`id` text PRIMARY KEY NOT NULL,
	`packaging_batch_id` text NOT NULL,
	`bom_line_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`item_name` text NOT NULL,
	`lot_number` text DEFAULT '' NOT NULL,
	`unit` text NOT NULL,
	`quantity` real NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_packaging_consumptions_batch` ON `packaging_consumptions` (`packaging_batch_id`);