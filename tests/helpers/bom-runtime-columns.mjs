// These columns were once supplied by catalog POST; migration 0118 now persists
// them. Fixtures may target either the historical or the current schema.
export function ensureBomRuntimeColumns(db){
 for(const [table,name]of [['bom_lines','catalog_item_id'],['bom_revisions','bom_name']])
  if(!db.prepare(`PRAGMA table_info(${table})`).all().some(c=>c.name===name))db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
}

// Explicit opt-in for tests of older, unrelated releases: the owner data packet
// is not part of a finance/purchase/session migration scenario. Its real entry,
// failure, replay and historical preservation are tested independently.
export function isolateOwnerBomDataMigration(db){
 db.exec('CREATE TABLE IF NOT EXISTS host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
 db.prepare('INSERT OR IGNORE INTO host_schema_updates(id) VALUES(?)').run('0119-bom-pdf-replacement');
}
