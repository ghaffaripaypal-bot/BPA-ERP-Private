CREATE TABLE `injection_material_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`request_no` text NOT NULL,
	`request_date` text NOT NULL,
	`machine_code` text NOT NULL,
	`mold_code` text DEFAULT '' NOT NULL,
	`part_name` text DEFAULT '' NOT NULL,
	`material_item_id` text NOT NULL,
	`material_name` text NOT NULL,
	`material_lot` text DEFAULT '' NOT NULL,
	`requested_kg` real NOT NULL,
	`approved_kg` real DEFAULT 0 NOT NULL,
	`delivered_kg` real DEFAULT 0 NOT NULL,
	`consumed_kg` real DEFAULT 0 NOT NULL,
	`color_type` text DEFAULT '' NOT NULL,
	`color_name` text DEFAULT '' NOT NULL,
	`color_code` text DEFAULT '' NOT NULL,
	`color_weight_kg` real DEFAULT 0 NOT NULL,
	`color_percent` real DEFAULT 0 NOT NULL,
	`drying_temperature` real DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'requested' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`requested_by_user_id` text NOT NULL,
	`requested_by_name` text NOT NULL,
	`approved_by_name` text DEFAULT '' NOT NULL,
	`approved_at` text DEFAULT '' NOT NULL,
	`delivered_by_name` text DEFAULT '' NOT NULL,
	`delivered_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `injection_material_requests_request_no_unique` ON `injection_material_requests` (`request_no`);--> statement-breakpoint
CREATE INDEX `idx_injection_material_requests_status_date` ON `injection_material_requests` (`status`,`request_date`);--> statement-breakpoint
CREATE INDEX `idx_injection_material_requests_material` ON `injection_material_requests` (`material_item_id`,`material_lot`);--> statement-breakpoint
ALTER TABLE `module_records` ADD `repair_pending_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `module_records` ADD `washing_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `module_records` ADD `returned_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `packaging_batches` ADD `packaging_counter` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `packaging_batches` ADD `delivered_qty` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `packaging_batches` ADD `box_consumed_qty` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `packaging_batches` ADD `box_scrap_qty` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `packaging_batches` ADD `carton_consumed_qty` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `packaging_batches` ADD `carton_scrap_qty` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `packaging_batches` ADD `discrepancy_qty` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `qc_inspections` ADD `module_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `qc_inspections` ADD `production_date` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `qc_inspections` ADD `batch_counter` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `qc_inspections` ADD `inspection_time` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `qc_template_items` ADD `method_tool` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `qc_template_items` ADD `check_frequency` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `qc_templates` ADD `module_pattern` text DEFAULT '*' NOT NULL;--> statement-breakpoint
ALTER TABLE `workflow_records` ADD `injection_material_request_id` text DEFAULT '' NOT NULL;