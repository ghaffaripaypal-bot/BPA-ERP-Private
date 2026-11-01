// Explicit deployment step only. Inherits the process token; never persists it.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {prepareQcWorkspaceSchema} from './qc-workspace-schema.mjs';
const root = fileURLToPath(new URL("../", import.meta.url));
const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
function query(sql) {
  const result = spawnSync(process.execPath, [wrangler, "d1", "execute", "bpa-erp-db", "--remote", "--config", "wrangler.production.jsonc", `--command=${sql}`, "--json", "--yes"], { cwd: root, encoding: "utf8", windowsHide: true });
  if (result.error || result.status !== 0) throw new Error("QC schema preparation failed. Check Account > D1 > Edit and the connection; Worker deployment must stop.");
  const output = JSON.parse(result.stdout);
  if (!Array.isArray(output) || output.some(item => item.success !== true)) throw new Error("D1 schema query was not successful.");
  return output;
}
try {
  const rows = query("PRAGMA table_info(qc_inspections)")[0]?.results;
  if (!Array.isArray(rows) || !rows.some(row => row.name === "source_operator_personnel_id")) throw new Error("QC prerequisite migration 0045 is missing. Stop and reconcile the schema first.");
  for (const column of ["part_name", "trace_reference"]) {
    if (!rows.some(row => row.name === column)) query(`ALTER TABLE qc_inspections ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
  }
  const verified = query("PRAGMA table_info(qc_inspections)")[0].results;
  if (!["part_name", "trace_reference"].every(name => verified.some(row => row.name === name))) throw new Error("QC schema verification failed.");
  await prepareQcWorkspaceSchema(query);
  console.log("QC trace columns verified. No templates or inspection data were rewritten.");
} catch (error) { console.error(error.message); process.exitCode = 1; }
