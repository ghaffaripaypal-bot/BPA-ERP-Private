ALTER TABLE `qc_inspections` ADD `source_machine` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `qc_inspections` ADD `source_material` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `qc_inspections` ADD `source_operator` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `qc_inspections` ADD `stop_form_no` text DEFAULT '' NOT NULL;
