// Copies the supplied SQLite file first. Writes are confined to a fresh temp
// directory with synthetic users/materials; the supplied file is never opened RW.
import {copyFileSync,existsSync,mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {previewWeightStandards,applyWeightStandards} from '../app/lib/injection-weight-standards.mjs';
import {readInjectionMaterialEstimates} from '../app/lib/injection-material-estimate.mjs';
import {readInjectionEligibility} from '../app/lib/injection-mold-catalog.mjs';
import {productionSupplyProjection,reservationStock} from '../app/lib/production-supply.mjs';
import {todayInTehran} from '../app/lib/factory-integrity.mjs';

const source=process.argv[2];if(!source)throw Error('Supply a local SQLite copy');
if(existsSync(source+'-wal')&&statSync(source+'-wal').size)throw Error('Source WAL is nonempty; use a consistent backup');
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const beforeSource=sha(source),parent=resolve(tmpdir()),dir=resolve(mkdtempSync(join(parent,'bpa-weight-check-')));
if(!dir.startsWith(parent+sep))throw Error('Unsafe temp directory');
const target=join(dir,'copy.sqlite');copyFileSync(source,target);let sql,host;
try{
 if(process.env.BPA_WEIGHT_SQLITE_BINDING){const {SqliteBinding}=await import(pathToFileURL(process.env.BPA_WEIGHT_SQLITE_BINDING).href);host=new SqliteBinding(target);sql=host.database;}else sql=new DatabaseSync(target);
 sql.exec('PRAGMA foreign_keys=ON');
 const operational=['inventory_items','inventory_movements','workflow_records','injection_output_receipts','bom_lines','production_orders'];
 const fingerprint=()=>Object.fromEntries(operational.map(table=>[table,createHash('sha256').update(JSON.stringify(sql.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all())).digest('hex')]));
 const before=fingerprint();
 if(!sql.prepare("SELECT 1 FROM sqlite_master WHERE name='el009_line_policy'").get())sql.exec(readFileSync(new URL('../drizzle/0133_el009_policy.sql',import.meta.url),'utf8'));
 const migration=readFileSync(new URL('../drizzle/0134_injection_weight_standards.sql',import.meta.url),'utf8');sql.exec(migration);sql.exec(migration);
 const uid='TEST-WEIGHT-'+randomUUID(),role='TEST-WEIGHT-ROLE-'+randomUUID(),mat='TEST-WEIGHT-MAT-'+randomUUID(),batch='TEST-WEIGHT-BATCH-'+randomUUID();
 sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES(?,?,?,?,1)').run(uid,uid,'کاربر آزمون',role);
 const session='TEST-WEIGHT-SESSION-'+randomUUID();sql.prepare('INSERT INTO app_sessions(id,user_id,expires_at) VALUES(?,?,?)').run(session,uid,'2999-01-01 00:00:00');
 for(const [view,edit] of [['admin',1],['admin:system-owner',0],['master-definitions',1]])sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_edit) VALUES(?,?,?,?,?)').run(randomUUID(),role,view,1,edit);
 sql.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)').run(mat,mat,mat,'کیلوگرم');
 const actor={id:uid,sessionId:session,displayName:'کاربر آزمون',roleTitle:role,permissions:[{viewId:'admin',canView:1},{viewId:'admin:system-owner',canView:1},{viewId:'master-definitions',canView:1,canEdit:1}]};
 const input={operationId:batch,sourceName:'synthetic-test.xlsx',sourceSha256:'a'.repeat(64),effectiveDate:todayInTehran(),reason:'آزمون مرجع مصنوعی',rows:[{partCode:'ET014',moldCode:'TM01',materialName:mat,gramsPerPiece:2,sourceSheet:'آزمون',sourceRow:7}]};
 const db=host||{prepare(q){let args=[];return{bind(...v){args=v;return this;},async first(){return sql.prepare(q).get(...args)||null;},async all(){return {results:sql.prepare(q).all(...args)};},async run(){const s=sql.prepare(q);return s.reader?{results:s.all(...args),meta:{changes:0}}:{meta:{changes:s.run(...args).changes}};}};},async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{for(const s of stmts)await s.run();sql.exec('COMMIT');}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const preview=await previewWeightStandards(db,input,actor);await applyWeightStandards(db,{...input,previewHash:preview.previewHash},actor);
 const projection=await productionSupplyProjection(db,{stockScope:'all-active'}),estimates=await readInjectionMaterialEstimates(db,projection,await readInjectionEligibility(db),reservationStock);
 const targetRows=estimates.filter(row=>row.partId===preview.rows[0].partId);
 if(!targetRows.length||targetRows.some(row=>row.status!=='estimate'||row.sourceKind!=='approved-standard'))throw Error('Reference estimate missing or ambiguous');
 if(JSON.stringify(before)!==JSON.stringify(fingerprint()))throw Error('Operational data changed');
 if(sql.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||sql.prepare('PRAGMA foreign_key_check').all().length)throw Error('Copy integrity failed');
 if(host)host.close();else sql.close();sql=null;host=null;
 if(sha(source)!==beforeSource)throw Error('Source changed');
 console.log(JSON.stringify({sourceUnchanged:true,operationalTablesUnchanged:operational.length,standards:1,estimatedOrders:targetRows.length,integrity:'ok',adapter:process.env.BPA_WEIGHT_SQLITE_BINDING?'production':'node:sqlite'}));
}finally{
 if(host)host.close();else if(sql)sql.close();
 rmSync(dir,{recursive:true,force:true});
}
