CREATE TABLE `personnel` (
	`id` text PRIMARY KEY NOT NULL,
	`personnel_no` text NOT NULL,
	`full_name` text NOT NULL,
	`department` text DEFAULT 'مونتاژ' NOT NULL,
	`job_title` text DEFAULT 'اپراتور' NOT NULL,
	`mobile` text DEFAULT '' NOT NULL,
	`default_shift_id` text DEFAULT 'SHIFT-1' NOT NULL,
	`service_route` text DEFAULT '' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_by_user_id` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `personnel_personnel_no_unique` ON `personnel` (`personnel_no`);
--> statement-breakpoint
CREATE INDEX `idx_personnel_department_active` ON `personnel` (`department`,`is_active`,`full_name`);
--> statement-breakpoint
CREATE TABLE `work_shifts` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`break_minutes` integer DEFAULT 90 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_by_user_id` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `work_shifts_code_unique` ON `work_shifts` (`code`);
--> statement-breakpoint
CREATE TABLE `payroll_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`period_label` text NOT NULL,
	`personnel_id` text NOT NULL,
	`personnel_name` text NOT NULL,
	`work_days` real DEFAULT 0 NOT NULL,
	`base_salary` real DEFAULT 0 NOT NULL,
	`overtime_minutes` integer DEFAULT 0 NOT NULL,
	`overtime_amount` real DEFAULT 0 NOT NULL,
	`undertime_minutes` integer DEFAULT 0 NOT NULL,
	`undertime_amount` real DEFAULT 0 NOT NULL,
	`lunch_cost` real DEFAULT 0 NOT NULL,
	`disciplinary_fine` real DEFAULT 0 NOT NULL,
	`performance_reward` real DEFAULT 0 NOT NULL,
	`advance_deduction` real DEFAULT 0 NOT NULL,
	`advance_sequence` integer DEFAULT 0 NOT NULL,
	`insurance_deduction` real DEFAULT 0 NOT NULL,
	`tax_deduction` real DEFAULT 0 NOT NULL,
	`other_earnings` real DEFAULT 0 NOT NULL,
	`other_deductions` real DEFAULT 0 NOT NULL,
	`service_driver_cost` real DEFAULT 0 NOT NULL,
	`gross_pay` real DEFAULT 0 NOT NULL,
	`total_deductions` real DEFAULT 0 NOT NULL,
	`net_pay` real DEFAULT 0 NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_payroll_period_personnel` ON `payroll_entries` (`period_label`,`personnel_id`);
--> statement-breakpoint
CREATE INDEX `idx_payroll_period_created` ON `payroll_entries` (`period_label`,`created_at`);
