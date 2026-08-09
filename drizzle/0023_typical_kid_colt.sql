CREATE TABLE `assembly_consumptions` (
	`id` text PRIMARY KEY NOT NULL,
	`workflow_record_id` text NOT NULL,
	`production_order_id` text NOT NULL,
	`cleanroom_request_id` text NOT NULL,
	`request_line_id` text NOT NULL,
	`item_name` text NOT NULL,
	`unit` text NOT NULL,
	`quantity` real NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_assembly_consumptions_request_line` ON `assembly_consumptions` (`cleanroom_request_id`,`request_line_id`);--> statement-breakpoint
CREATE INDEX `idx_assembly_consumptions_workflow` ON `assembly_consumptions` (`workflow_record_id`);--> statement-breakpoint
ALTER TABLE `workflow_records` ADD `cleanroom_request_id` text DEFAULT '' NOT NULL;