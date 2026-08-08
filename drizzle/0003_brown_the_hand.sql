CREATE TABLE `production_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_code` text NOT NULL,
	`plan_month` text NOT NULL,
	`product_name` text NOT NULL,
	`target_count` integer NOT NULL,
	`start_date` text NOT NULL,
	`due_date` text NOT NULL,
	`lot_number` text DEFAULT '' NOT NULL,
	`priority` text DEFAULT 'normal' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `production_plans_plan_code_unique` ON `production_plans` (`plan_code`);--> statement-breakpoint
CREATE INDEX `idx_production_plans_created_at` ON `production_plans` (`created_at`);