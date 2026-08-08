CREATE TABLE `purchase_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`request_no` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`subject` text NOT NULL,
	`warehouse_id` text DEFAULT '' NOT NULL,
	`supplier_name` text DEFAULT '' NOT NULL,
	`priority` text DEFAULT 'normal' NOT NULL,
	`items` text DEFAULT '[]' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`attachment_url` text DEFAULT '' NOT NULL,
	`requested_by_user_id` text NOT NULL,
	`requested_by_name` text NOT NULL,
	`approved_by_user_id` text DEFAULT '' NOT NULL,
	`approved_by_name` text DEFAULT '' NOT NULL,
	`approved_at` text DEFAULT '' NOT NULL,
	`buyer_user_id` text DEFAULT '' NOT NULL,
	`buyer_name` text DEFAULT '' NOT NULL,
	`purchased_at` text DEFAULT '' NOT NULL,
	`received_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `purchase_requests_request_no_unique` ON `purchase_requests` (`request_no`);--> statement-breakpoint
CREATE INDEX `idx_purchase_requests_status_created` ON `purchase_requests` (`status`,`created_at`);