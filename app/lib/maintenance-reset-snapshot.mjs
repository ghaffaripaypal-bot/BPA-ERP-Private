export async function ensureMaintenanceResetTokenSchema(d1){
 await d1.prepare(`CREATE TABLE IF NOT EXISTS maintenance_reset_tokens (
  id TEXT PRIMARY KEY NOT NULL, token_hash TEXT NOT NULL UNIQUE, requested_by_user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL, used_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  snapshot_json TEXT NOT NULL DEFAULT ''
 )`).run();
 const columns=await d1.prepare('PRAGMA table_info(maintenance_reset_tokens)').all();
 const names=new Set((columns.results||[]).map(row=>row.name));
 if(!names.has('snapshot_json')){
  await d1.prepare("ALTER TABLE maintenance_reset_tokens ADD COLUMN snapshot_json TEXT NOT NULL DEFAULT ''").run();
 }
 return d1;
}

const activeTokens = "used_at='' AND snapshot_json GLOB 'reset-v2:*'";
export function resetSeal(tables) {
 return 'reset-v2:'+JSON.stringify(tables);
}

export async function installResetFences(d1,tables){
 const statements=[d1.prepare(`CREATE INDEX IF NOT EXISTS idx_pending_reset_fence ON maintenance_reset_tokens(id) WHERE ${activeTokens}`)];
 for(const table of tables){
  if(!/^[a-z_][a-z0-9_]*$/.test(table))throw Error('INVALID_RESET_TABLE');
  for(const operation of ['INSERT','UPDATE','DELETE']){
   // The partial index covers only outstanding safety exports. A write expires them
   // in its own transaction; a rolled-back write therefore preserves their validity.
   statements.push(d1.prepare(`CREATE TRIGGER IF NOT EXISTS reset_fence_${table}_${operation}
    AFTER ${operation} ON "${table}" BEGIN
     UPDATE maintenance_reset_tokens SET snapshot_json='reset-stale' WHERE ${activeTokens};
    END`));
  }
 }
 await d1.batch(statements);
}
