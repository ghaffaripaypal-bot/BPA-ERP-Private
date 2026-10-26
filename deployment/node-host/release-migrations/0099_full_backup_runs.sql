-- Additive canonical evidence only. No legacy JSON history is backfilled.
CREATE TABLE IF NOT EXISTS full_backup_runs (
 id TEXT PRIMARY KEY NOT NULL,
 kind TEXT NOT NULL CHECK(kind='daily'),
 status TEXT NOT NULL CHECK(status IN ('running','succeeded','failed')),
 started_at TEXT NOT NULL,
 finished_at TEXT NOT NULL DEFAULT '',
 replica_required INTEGER NOT NULL CHECK(replica_required IN (0,1)),
 error_code TEXT NOT NULL DEFAULT '',
 bytes INTEGER NOT NULL DEFAULT 0 CHECK(bytes>=0),
 sha256 TEXT NOT NULL DEFAULT '',
 table_count INTEGER NOT NULL DEFAULT 0 CHECK(table_count>=0),
 record_count INTEGER NOT NULL DEFAULT 0 CHECK(record_count>=0),
 object_count INTEGER NOT NULL DEFAULT 0 CHECK(object_count>=0),
 CHECK((status='running' AND finished_at='') OR (status<>'running' AND finished_at<>''))
);
CREATE INDEX IF NOT EXISTS idx_full_backup_runs_started ON full_backup_runs(started_at DESC);
CREATE TABLE IF NOT EXISTS full_backup_destinations (
 run_id TEXT NOT NULL REFERENCES full_backup_runs(id),
 destination TEXT NOT NULL CHECK(destination IN ('primary','drive')),
 status TEXT NOT NULL CHECK(status IN ('pending','verified','failed','not_configured')),
 verified_at TEXT NOT NULL DEFAULT '',
 bytes INTEGER NOT NULL DEFAULT 0 CHECK(bytes>=0),
 sha256 TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(run_id,destination),
 CHECK((status='verified' AND verified_at<>'' AND bytes>0 AND length(sha256)=64) OR (status<>'verified' AND verified_at=''))
);
CREATE TRIGGER IF NOT EXISTS full_backup_terminal_immutable BEFORE UPDATE ON full_backup_runs
WHEN OLD.status<>'running' BEGIN SELECT RAISE(ABORT,'FULL_BACKUP_RUN_TERMINAL'); END;
CREATE TRIGGER IF NOT EXISTS full_backup_run_no_delete BEFORE DELETE ON full_backup_runs
BEGIN SELECT RAISE(ABORT,'FULL_BACKUP_RUN_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS full_backup_destination_terminal BEFORE UPDATE ON full_backup_destinations
WHEN OLD.status<>'pending' BEGIN SELECT RAISE(ABORT,'FULL_BACKUP_DESTINATION_TERMINAL'); END;
CREATE TRIGGER IF NOT EXISTS full_backup_destination_no_delete BEFORE DELETE ON full_backup_destinations
BEGIN SELECT RAISE(ABORT,'FULL_BACKUP_DESTINATION_IMMUTABLE'); END;
