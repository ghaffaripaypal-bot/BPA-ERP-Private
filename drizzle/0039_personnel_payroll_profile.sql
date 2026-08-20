ALTER TABLE `personnel` ADD `employment_start_date` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `personnel` ADD `marital_status` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `personnel` ADD `children_count` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `personnel` ADD `children_status` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `personnel` ADD `insurance_history` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `personnel` ADD `bank_name` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `personnel` ADD `card_no` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `personnel` ADD `iban` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `personnel` ADD `account_holder_name` text DEFAULT '' NOT NULL;
