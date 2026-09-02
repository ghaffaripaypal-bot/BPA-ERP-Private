-- Controlled Production-runtime-drift baseline. The read-only schema preflight must
-- confirm that all eleven former runtime-DDL columns already exist and that only
-- purchase idempotency remains absent before this migration track is selected.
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
VALUES ('0044-controlled-runtime-schema', 'production-runtime-drift');
