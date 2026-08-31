-- Controlled runtime-schema boundary. Do not apply without the documented preflight.
-- These constant defaults preserve existing rows while moving former route-time
-- ALTER TABLE work into the versioned D1 migration chain.
ALTER TABLE `factory_users` ADD `mobile` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `factory_users` ADD `last_seen_at` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `bom_revisions` ADD `bom_name` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `bom_lines` ADD `catalog_item_id` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `production_orders` ADD `completed_date` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `production_orders` ADD `completed_by_name` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `production_orders` ADD `closed_at` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `purchase_requests` ADD `approval_comment` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `purchase_requests` ADD `attachment_name` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `purchase_requests` ADD `attachment_type` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `purchase_requests` ADD `attachment_data` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `purchase_requests` ADD `idempotency_key` TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_purchase_request_requester_idempotency`
ON `purchase_requests` (`requested_by_user_id`, `idempotency_key`)
WHERE `idempotency_key` <> '';
--> statement-breakpoint
CREATE TABLE `schema_migration_baselines` (
	`logical_version` TEXT PRIMARY KEY NOT NULL,
	`baseline_marker` TEXT NOT NULL,
	`applied_at` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
INSERT INTO `schema_migration_baselines` (`logical_version`, `baseline_marker`)
VALUES ('0044-controlled-runtime-schema', 'fresh-chain');
