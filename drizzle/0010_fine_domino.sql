CREATE TABLE `bom_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`bom_revision_id` text NOT NULL,
	`section` text DEFAULT '' NOT NULL,
	`item_name` text NOT NULL,
	`item_code` text DEFAULT '' NOT NULL,
	`quantity` text DEFAULT '' NOT NULL,
	`unit` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_bom_lines_revision` ON `bom_lines` (`bom_revision_id`);--> statement-breakpoint
CREATE TABLE `bom_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`revision_no` integer NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`source_name` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_by_user_id` text DEFAULT 'system' NOT NULL,
	`created_by_name` text DEFAULT 'سیستم' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_bom_revisions_product_revision` ON `bom_revisions` (`product_id`,`revision_no`);--> statement-breakpoint
CREATE TABLE `form_corrections` (
	`id` text PRIMARY KEY NOT NULL,
	`source_type` text NOT NULL,
	`source_id` text NOT NULL,
	`reason` text NOT NULL,
	`correction_data` text DEFAULT '{}' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_form_corrections_source` ON `form_corrections` (`source_type`,`source_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`family` text DEFAULT 'تروکار' NOT NULL,
	`variant` text DEFAULT '' NOT NULL,
	`bom_status` text DEFAULT 'ready' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_by_user_id` text DEFAULT 'system' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_code_unique` ON `products` (`code`);--> statement-breakpoint
CREATE TABLE `warehouse_user_access` (
	`id` text PRIMARY KEY NOT NULL,
	`warehouse_id` text NOT NULL,
	`user_id` text NOT NULL,
	`can_view` integer DEFAULT true NOT NULL,
	`can_record` integer DEFAULT false NOT NULL,
	`can_edit` integer DEFAULT false NOT NULL,
	`can_approve` integer DEFAULT false NOT NULL,
	`updated_by_user_id` text DEFAULT 'system' NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_warehouse_user_access_warehouse_user` ON `warehouse_user_access` (`warehouse_id`,`user_id`);