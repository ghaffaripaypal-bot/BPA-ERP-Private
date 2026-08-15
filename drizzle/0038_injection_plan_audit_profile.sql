ALTER TABLE `injection_weekly_plans` ADD `updated_by_name` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `injection_weekly_plans` ADD `updated_at` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `factory_users` ADD `avatar_key` text DEFAULT '' NOT NULL;
