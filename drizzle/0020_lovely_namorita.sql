CREATE TABLE `production_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`order_code` text NOT NULL,
	`plan_id` text NOT NULL,
	`plan_code` text NOT NULL,
	`product_name` text NOT NULL,
	`bom_revision_id` text NOT NULL,
	`bom_revision_no` integer NOT NULL,
	`work_date` text NOT NULL,
	`target_count` integer NOT NULL,
	`responsible_name` text NOT NULL,
	`status` text DEFAULT 'released' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `production_orders_order_code_unique` ON `production_orders` (`order_code`);--> statement-breakpoint
CREATE INDEX `idx_production_orders_plan_date` ON `production_orders` (`plan_id`,`work_date`,`created_at`);