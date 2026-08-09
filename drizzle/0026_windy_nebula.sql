CREATE TABLE `qc_inspection_results` (
	`id` text PRIMARY KEY NOT NULL,
	`inspection_id` text NOT NULL,
	`template_item_id` text NOT NULL,
	`criterion` text NOT NULL,
	`specification` text DEFAULT '' NOT NULL,
	`result_value` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_qc_inspection_results_inspection` ON `qc_inspection_results` (`inspection_id`);--> statement-breakpoint
CREATE TABLE `qc_inspections` (
	`id` text PRIMARY KEY NOT NULL,
	`inspection_no` text NOT NULL,
	`template_id` text NOT NULL,
	`template_name` text NOT NULL,
	`stage` text NOT NULL,
	`source_release_id` text DEFAULT '' NOT NULL,
	`product_name` text NOT NULL,
	`lot_number` text DEFAULT '' NOT NULL,
	`supplier_name` text DEFAULT '' NOT NULL,
	`received_qty` real DEFAULT 0 NOT NULL,
	`sample_size` integer DEFAULT 0 NOT NULL,
	`accepted_qty` real DEFAULT 0 NOT NULL,
	`rejected_qty` real DEFAULT 0 NOT NULL,
	`result` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`inspected_by_user_id` text NOT NULL,
	`inspected_by_name` text NOT NULL,
	`inspected_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `qc_inspections_inspection_no_unique` ON `qc_inspections` (`inspection_no`);--> statement-breakpoint
CREATE INDEX `idx_qc_inspections_release_created` ON `qc_inspections` (`source_release_id`,`inspected_at`);--> statement-breakpoint
CREATE INDEX `idx_qc_inspections_lot_created` ON `qc_inspections` (`lot_number`,`inspected_at`);--> statement-breakpoint
CREATE TABLE `qc_template_items` (
	`id` text PRIMARY KEY NOT NULL,
	`template_id` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`category` text DEFAULT '' NOT NULL,
	`criterion` text NOT NULL,
	`specification` text DEFAULT '' NOT NULL,
	`result_type` text DEFAULT 'pass_fail' NOT NULL,
	`options_json` text DEFAULT '[]' NOT NULL,
	`min_value` real,
	`max_value` real,
	`unit` text DEFAULT '' NOT NULL,
	`is_required` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_qc_template_items_template_sort` ON `qc_template_items` (`template_id`,`sort_order`);--> statement-breakpoint
CREATE TABLE `qc_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`stage` text NOT NULL,
	`product_pattern` text DEFAULT '*' NOT NULL,
	`source_type` text DEFAULT '' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_by_user_id` text DEFAULT 'system' NOT NULL,
	`created_by_name` text DEFAULT 'سیستم' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_qc_templates_stage_active` ON `qc_templates` (`stage`,`is_active`);