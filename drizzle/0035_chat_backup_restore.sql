CREATE TABLE `conversations` (
	`id` text PRIMARY KEY NOT NULL, `type` text NOT NULL, `direct_key` text DEFAULT '' NOT NULL,
	`title` text DEFAULT '' NOT NULL, `description` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL, `created_by_name` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL, `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_conversations_direct_key` ON `conversations` (`direct_key`) WHERE `direct_key` <> '';
--> statement-breakpoint
CREATE INDEX `idx_conversations_type_updated` ON `conversations` (`type`,`updated_at`);
--> statement-breakpoint
CREATE TABLE `conversation_members` (
	`id` text PRIMARY KEY NOT NULL, `conversation_id` text NOT NULL, `user_id` text NOT NULL,
	`role` text DEFAULT 'member' NOT NULL, `last_read_at` text DEFAULT '' NOT NULL,
	`joined_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_conversation_members_conversation_user` ON `conversation_members` (`conversation_id`,`user_id`);
--> statement-breakpoint
CREATE INDEX `idx_conversation_members_user` ON `conversation_members` (`user_id`,`conversation_id`);
--> statement-breakpoint
CREATE TABLE `conversation_messages` (
	`id` text PRIMARY KEY NOT NULL, `conversation_id` text NOT NULL, `sender_user_id` text NOT NULL,
	`sender_name` text NOT NULL, `body` text NOT NULL, `edited_at` text DEFAULT '' NOT NULL,
	`deleted_at` text DEFAULT '' NOT NULL, `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_conversation_messages_conversation_created` ON `conversation_messages` (`conversation_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_conversation_messages_sender` ON `conversation_messages` (`sender_user_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE `maintenance_backup_history` (
	`id` text PRIMARY KEY NOT NULL, `action` text NOT NULL, `file_name` text DEFAULT '' NOT NULL,
	`schema_version` integer DEFAULT 0 NOT NULL, `table_count` integer DEFAULT 0 NOT NULL,
	`record_count` integer DEFAULT 0 NOT NULL, `detail` text DEFAULT '' NOT NULL,
	`created_by_user_id` text NOT NULL, `created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_maintenance_backup_history_created` ON `maintenance_backup_history` (`created_at`);
