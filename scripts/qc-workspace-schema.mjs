import {readFileSync} from 'node:fs';
const migration=readFileSync(new URL('../drizzle/0056_qc_entity_workspace.sql',import.meta.url),'utf8');
// Existing deployments include runtime-managed columns. Add only missing fields;
// never recreate a table, rewrite historic inspections or promote templates.
export async function prepareQcWorkspaceSchema(query) {
  const additions=[...migration.matchAll(/ALTER TABLE (\w+) ADD COLUMN (\w+) ([^;]+);/g)];
  for(const [,table,column,definition] of additions){
    const result=await query(`PRAGMA table_info(${table})`),columns=result[0]?.results;
    if(!Array.isArray(columns)||!columns.length)throw Error(`Required QC table is missing: ${table}`);
    if(!columns.some(c=>c.name===column))await query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
  const rest=migration.replace(/ALTER TABLE \w+ ADD COLUMN \w+ [^;]+;/g,'').replace(/CREATE INDEX /g,'CREATE INDEX IF NOT EXISTS ').replace(/CREATE TRIGGER /g,'CREATE TRIGGER IF NOT EXISTS ');
  await query(rest);
  for(const [,table,column] of additions){
    const result=await query(`PRAGMA table_info(${table})`);
    if(!result[0]?.results?.some(c=>c.name===column))throw Error(`QC column verification failed: ${table}.${column}`);
  }
}
