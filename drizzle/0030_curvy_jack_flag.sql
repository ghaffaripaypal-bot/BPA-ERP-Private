CREATE TABLE `role_permissions` (
	`id` text PRIMARY KEY NOT NULL,
	`role_title` text NOT NULL,
	`view_id` text NOT NULL,
	`can_view` integer DEFAULT false NOT NULL,
	`can_record` integer DEFAULT false NOT NULL,
	`can_edit` integer DEFAULT false NOT NULL,
	`can_approve` integer DEFAULT false NOT NULL,
	`updated_by_user_id` text DEFAULT '' NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_role_permissions_role_view` ON `role_permissions` (`role_title`,`view_id`);