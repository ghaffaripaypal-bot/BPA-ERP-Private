ALTER TABLE `injection_weekly_plans` ADD `replacement_mold_code` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `production_plans` ADD `plan_batch_code` text DEFAULT '' NOT NULL;