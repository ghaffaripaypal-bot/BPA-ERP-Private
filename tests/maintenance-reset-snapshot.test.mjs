import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {ensureMaintenanceResetTokenSchema,installResetFences,resetSeal} from '../app/lib/maintenance-reset-snapshot.mjs';

test('a same-row edit invalidates a safety export, and rolling back that edit preserves it',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  const d1={prepare(query){const execute=()=>sql.prepare(query).run();return {run:execute,all:()=>({results:sql.prepare(query).all()})};},batch(statements){for(const statement of statements)statement.run();}};
  await ensureMaintenanceResetTokenSchema(d1);
  sql.exec("CREATE TABLE forms (id INTEGER PRIMARY KEY, note TEXT); INSERT INTO forms VALUES(1,'before')");
  await installResetFences(d1,['forms']);
  const seal=resetSeal(['forms']),read=()=>sql.prepare('SELECT snapshot_json FROM maintenance_reset_tokens').get().snapshot_json;
  sql.prepare("INSERT INTO maintenance_reset_tokens(id,token_hash,requested_by_user_id,expires_at,snapshot_json) VALUES('T','h','u','2099',?)").run(seal);
  sql.exec("BEGIN; UPDATE forms SET note='after'; ROLLBACK");assert.equal(read(),seal);
  sql.exec("UPDATE forms SET note='after'");assert.equal(read(),'reset-stale');
 }finally{sql.close();}
});
