CREATE TABLE `api_access_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`label` text NOT NULL,
	`token_hash` text NOT NULL,
	`token_prefix` text NOT NULL,
	`last_used_at` text DEFAULT '' NOT NULL,
	`revoked_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `api_access_tokens_token_hash_unique` ON `api_access_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `idx_api_access_tokens_hash` ON `api_access_tokens` (`token_hash`);--> statement-breakpoint
ALTER TABLE `factory_users` ADD `email` text DEFAULT '' NOT NULL;