CREATE TABLE `factory_users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`display_name` text NOT NULL,
	`role_title` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `factory_users_username_unique` ON `factory_users` (`username`);--> statement-breakpoint
ALTER TABLE `module_records` ADD `operator_user_id` text DEFAULT '' NOT NULL;