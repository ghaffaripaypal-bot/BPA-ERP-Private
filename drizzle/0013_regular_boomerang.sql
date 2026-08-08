CREATE TABLE `injection_weekly_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`week_label` text NOT NULL,
	`plan_id` text DEFAULT '' NOT NULL,
	`product_name` text NOT NULL,
	`target_count` integer NOT NULL,
	`status` text DEFAULT 'announced' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`announced_by_user_id` text NOT NULL,
	`announced_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_injection_weekly_plans_week` ON `injection_weekly_plans` (`week_label`,`created_at`);