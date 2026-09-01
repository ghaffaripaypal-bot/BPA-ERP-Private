-- Additive normalized production evidence. Existing workflow_records stay intact;
-- no historical JSON is interpreted or backfilled into child records.
ALTER TABLE `workflow_records` ADD `operator_personnel_id` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `workflow_records` ADD `operator_name_snapshot` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
-- The existing independent in-process QC path keeps source_operator as the
-- immutable display snapshot and gains a stable active Personnel Master key.
ALTER TABLE `qc_inspections` ADD `source_operator_personnel_id` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
-- Governance defaults are deliberately fail-closed. Existing seed and legacy
-- templates remain Candidate/NOT_READY until an authorized source supplies an
-- exact Product Master ID + family mapping and marks the template ERP ready.
ALTER TABLE `qc_templates` ADD `governance_status` TEXT NOT NULL DEFAULT 'Candidate';
--> statement-breakpoint
ALTER TABLE `qc_templates` ADD `erp_ready` INTEGER NOT NULL DEFAULT 0 CHECK (`erp_ready` IN (0, 1));
--> statement-breakpoint
ALTER TABLE `qc_templates` ADD `product_id` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `qc_templates` ADD `product_family` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX `idx_qc_templates_official_product`
ON `qc_templates` (`stage`, `governance_status`, `erp_ready`, `product_id`, `product_family`, `is_active`);
--> statement-breakpoint
CREATE TABLE `production_waste_rows` (
	`id` TEXT PRIMARY KEY NOT NULL,
	`workflow_record_id` TEXT NOT NULL,
	`sort_order` INTEGER NOT NULL,
	`item_name` TEXT NOT NULL,
	`quantity` INTEGER NOT NULL CHECK (`quantity` >= 0),
	`reason` TEXT NOT NULL DEFAULT '',
	`created_at` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (`workflow_record_id`) REFERENCES `workflow_records`(`id`) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX `idx_production_waste_workflow_order`
ON `production_waste_rows` (`workflow_record_id`, `sort_order`, `created_at`);
--> statement-breakpoint
CREATE TABLE `production_in_process_inspections` (
	`id` TEXT PRIMARY KEY NOT NULL,
	`workflow_record_id` TEXT NOT NULL,
	`sort_order` INTEGER NOT NULL,
	`product_name_snapshot` TEXT NOT NULL,
	`product_family_snapshot` TEXT NOT NULL,
	`operator_personnel_id` TEXT NOT NULL,
	`operator_name_snapshot` TEXT NOT NULL,
	`inspection_time` TEXT NOT NULL,
	`cumulative_total_count` INTEGER NOT NULL CHECK (`cumulative_total_count` >= 0),
	`sample_count` INTEGER NOT NULL CHECK (`sample_count` >= 0),
	`healthy_count` INTEGER NOT NULL CHECK (`healthy_count` >= 0),
	`rejected_count` INTEGER NOT NULL CHECK (`rejected_count` >= 0),
	`result` TEXT NOT NULL CHECK (`result` IN ('healthy', 'rejected')),
	`notes` TEXT NOT NULL DEFAULT '',
	`criteria_template_id` TEXT NOT NULL DEFAULT '',
	`criteria_template_name_snapshot` TEXT NOT NULL DEFAULT '',
	`created_at` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (`workflow_record_id`) REFERENCES `workflow_records`(`id`) ON DELETE RESTRICT,
	FOREIGN KEY (`operator_personnel_id`) REFERENCES `personnel`(`id`) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX `idx_production_inspection_workflow_order`
ON `production_in_process_inspections` (`workflow_record_id`, `sort_order`, `inspection_time`, `created_at`);
--> statement-breakpoint
CREATE TABLE `production_inspection_parameter_results` (
	`id` TEXT PRIMARY KEY NOT NULL,
	`inspection_id` TEXT NOT NULL,
	`sort_order` INTEGER NOT NULL,
	`criteria_template_id` TEXT NOT NULL,
	`criterion_id` TEXT NOT NULL,
	`criterion_snapshot` TEXT NOT NULL,
	`specification_snapshot` TEXT NOT NULL DEFAULT '',
	`result_value` TEXT NOT NULL DEFAULT '',
	`status` TEXT NOT NULL CHECK (`status` IN ('healthy', 'rejected')),
	`notes` TEXT NOT NULL DEFAULT '',
	`created_at` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (`inspection_id`) REFERENCES `production_in_process_inspections`(`id`) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX `idx_production_parameter_inspection_order`
ON `production_inspection_parameter_results` (`inspection_id`, `sort_order`, `created_at`);
