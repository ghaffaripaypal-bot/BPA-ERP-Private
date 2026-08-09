ALTER TABLE `factory_users` ADD `pin_salt` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `factory_users` ADD `pin_iterations` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `factory_users` ADD `must_change_pin` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `factory_users` ADD `failed_login_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `factory_users` ADD `locked_until` text DEFAULT '' NOT NULL;