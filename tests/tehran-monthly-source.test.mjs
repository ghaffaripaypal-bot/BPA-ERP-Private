import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createRequire} from 'node:module';
import path from 'node:path';
import {massReferences} from '../app/lib/tehran-monthly-mass.server.mjs';
import {buildTehranMonthlyCardex,parseTehranMonth} from '../app/lib/tehran-monthly-cardex.mjs';
import {buildPdfBomReplacementSql} from '../scripts/build-bom-pdf-replacement.mjs';
import {readTehranMonthlyCardex} from '../app/lib/tehran-monthly-cardex-data.server.mjs';

test('the actual report browser bundle contains no donor mass packet or full canonical recipe metadata',async()=>{
 const require=createRequire(import.meta.url),esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));
 const bundle=await esbuild.build({entryPoints:['app/sections/TehranMonthlyCardex.tsx'],bundle:true,write:false,platform:'browser',format:'esm',external:['react','xlsx-js-style'],loader:{'.css':'empty'},logLevel:'silent'});
 const bytes=bundle.outputFiles.map(file=>file.text).join('\n');
 assert.doesNotMatch(bytes,/bpa-tehran-material-mass-server-v1|sourceCandidateSha256|BOM-PDF-20261031-BPD-10-1:mass-cell/);
 assert.doesNotMatch(bytes,/e9ca16f67bc49e00e50846710cd9b4d556ff62255fa5ee735ac236636391e19c/);
});

test('frozen server reference binds all26 PDF definitions, exact hashes/pages/groups and explicit unknown or zero materials',()=>{
 assert.equal(massReferences.length,26);
 for(const reference of massReferences){
  const bytes=readFileSync(new URL('../docs/data/bom-pdf-20261031/'+reference.source.file,import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),reference.source.sha256);
  assert.ok(reference.source.page>0);assert.ok(reference.lines.length>0);
  for(const entry of Object.values(reference.materials))assert.equal(new Set(entry.groups.map(group=>group.id)).size,entry.groups.length);
 }
 const lookup=id=>massReferences.find(reference=>reference.revisionId==='BOM-PDF-20261031-'+id);
 assert.equal(lookup('BPD-10-1').materials.PC.grams,68.02);assert.equal(lookup('BPD-10-2').materials.PC.grams,71.28);
 assert.equal(lookup('BPD-10-1').materials.ABS.grams,46.8);assert.equal(lookup('BPS-10-1').materials.PC.grams,41.21);
 assert.equal(lookup('HMC-XL-1').materials.ABS.grams,7.18);assert.equal(lookup('HMC-L-1').materials.PC,undefined);
 assert.deepEqual(lookup('HPB-L-1').materials,{});assert.deepEqual(lookup('PA-BF-23-1').materials,{});
 assert.equal(lookup('STP-60P-1').materials.ABS.grams,0);
});

test('the real PDF importer produces all26 exact formulas accepted by the SELECT-only report without master or stock changes',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  for(const name of readdirSync('drizzle').filter(name=>/^\d{4}_.+\.sql$/.test(name)&&Number(name.slice(0,4))<119).sort())sql.exec(readFileSync('drizzle/'+name,'utf8'));
  const manifest=JSON.parse(readFileSync('docs/data/bom-pdf-20261031/definitions.json','utf8'));
  const masterRows=new Map(manifest.definitions.flatMap(def=>def.rows).filter(row=>row.catalogCode).map(row=>[row.catalogCode,row]));
  for(const [code,row] of masterRows)sql.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)').run('SYN-CAT-'+code,code,row.catalogName,row.catalogBaseUnit);
  for(const def of new Map(manifest.definitions.map(def=>[def.productCode,def])).values())sql.prepare('INSERT INTO products(id,code,name) VALUES(?,?,?)').run('SYN-P-'+def.productCode,def.productCode,def.productName);
  sql.exec(buildPdfBomReplacementSql(manifest));
  for(const revision of sql.prepare('SELECT r.*,p.code,p.name FROM bom_revisions r JOIN products p ON p.id=r.product_id').all()){
   const id='SYN-PACK-'+revision.id;
   sql.prepare(`INSERT INTO packaging_batches(id,batch_no,source_release_id,source_workflow_record_id,source_inventory_item_id,product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,packaging_date,created_by_user_id,created_by_name) VALUES(?,?,?,'','SYN-I',?,?,?,'SYN-L','SYN-L',10,'1405/08/04','SYN-U','Synthetic')`).run(id,id,'ready-stock:SYN-I',revision.name,revision.id,revision.revision_no);
   sql.prepare(`INSERT INTO ready_packaging_evidence(packaging_batch_id,product_code,rule_version,authenticity_label_count,snapshot_json) VALUES(?,?,'selected-ready-bom-v2',10,'{}')`).run(id,revision.code);
  }
  const before=sql.prepare('SELECT total_changes() n').get().n,masters=JSON.stringify(sql.prepare('SELECT * FROM bom_lines ORDER BY id').all());sql.exec('PRAGMA query_only=ON');
  const db={prepare(query){assert.match(query,/^SELECT\b/);return {first:async()=>sql.prepare(query).get()};}};
  const report=await readTehranMonthlyCardex(db,parseTehranMonth(new URLSearchParams('month=1405/08')),massReferences);
  assert.equal(report.production.length,26);assert.equal(report.issues.length,11,'eleven product formulas have at least one absent material family');
  assert.equal(report.production.reduce((sum,row)=>sum+Number(row.PC.kg===null)+Number(row.ABS.kg===null),0),14);
  assert.equal(report.production.find(row=>row.bomRevisionId.endsWith('BPD-10-1')).PC.kg,0.6802);
  assert.equal(report.production.find(row=>row.bomRevisionId.endsWith('STP-60P-1')).ABS.kg,0);
  assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);assert.equal(JSON.stringify(sql.prepare('SELECT * FROM bom_lines ORDER BY id').all()),masters);
 }finally{sql.close();}
});

test('actual source reference matches builder-shaped migrated recipe, while quantity and provenance edits lose mass',()=>{
 const reference=massReferences.find(row=>row.revisionId==='BOM-PDF-20261031-BPD-10-1');
 const data={products:[{id:'SYN-P',code:reference.productCode,name:'Synthetic product'}],revisions:[{id:reference.revisionId,product_id:'SYN-P',revision_no:91,status:'archived',bom_name:reference.bomName,source_name:reference.sourceName,notes:reference.notes}],
  lines:reference.lines.map(line=>({...line,bom_revision_id:reference.revisionId,item_name:line.sourceItemName,item_code:'',catalog_item_id:''})),catalog:[],
  batches:[{id:'SYN-PK',product_name:'Synthetic product',bom_revision_id:reference.revisionId,bom_revision_no:91,packed_qty:10,packaging_date:'1405/08/04',status:'pending',source_release_id:'ready-stock:SYN-I',source_workflow_record_id:''}],
  readyEvidence:[{packaging_batch_id:'SYN-PK',product_code:reference.productCode}]};
 const scope=parseTehranMonth(new URLSearchParams('month=1405/08'));
 let report=buildTehranMonthlyCardex(data,scope,massReferences);assert.equal(report.production[0].PC.kg,0.6802);assert.equal(report.production[0].ABS.kg,0.468);
 data.lines[0].quantity='9';report=buildTehranMonthlyCardex(data,scope,massReferences);assert.equal(report.production[0].PC.kg,null);
 data.lines[0].quantity=reference.lines[0].quantity;data.lines[0].notes='{}';assert.equal(buildTehranMonthlyCardex(data,scope,massReferences).production[0].ABS.kg,null);
});
