import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { releaseMigrations } from '../../deployment/node-host/release-migrations.mjs';

const drizzle = new URL('../../drizzle/', import.meta.url);

export function stageHostMigrationFixture(test) {
  const directory = mkdtempSync(join(tmpdir(), 'bpa-host-migrations-'));
  test.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const { file, source } of releaseMigrations) {
    copyFileSync(new URL(source || file, drizzle), join(directory, file));
  }
  return pathToFileURL(directory + sep);
}

// Fixtures focused on an older migration inherit the unrelated startup schema
// before taking their preservation snapshot or simulating installed markers.
export function seed0420AdditiveFixture(database) {
  for (const file of ['0136_warehouse_stock_locations.sql', '0137_two_stage_leave.sql'])
    database.exec(readFileSync(new URL(file, drizzle), 'utf8'));
}

// These fixtures intentionally mark later migrations as installed; use their
// reviewed SQL so the marker agrees with sqlite_schema on publisher replay.
export function seedVerifiedHostSchema(database) {
  for (const file of [
    '0156_bom_revision_amendments.sql', '0157_bom_plan_cutovers.sql', '0159_erp_assistant_private_history.sql',
    '0160_erp_assistant_documents.sql', '0161_erp_assistant_aliases.sql', '0162_personnel_supervision_overrides.sql',
    '0163_goods_requests.sql',
    '0164_goods_request_approvals.sql', '0165_erp_assistant_preferences.sql', '0166_raw_parts_transfer_catalog.sql',
    '0168_hr_request_amendments.sql', '0172_leave_request_sms.sql',
    '0173_exit_permits.sql', '0174_qc_invoice_no.sql', '0175_module_rate_history.sql',
  ])
    database.exec(readFileSync(new URL(file, drizzle), 'utf8'));
}
