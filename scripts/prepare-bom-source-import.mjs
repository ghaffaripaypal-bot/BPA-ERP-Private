import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';import {fileURLToPath} from 'node:url';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {prepareSourcePlan,databaseBasis,applySourcePlan,digest} from './bom-source-import.mjs';
const dir=new URL('../output/raw-stock-20261027/',import.meta.url);
const source=JSON.parse(await fs.readFile(new URL('bom-variants.private.json',dir),'utf8'));
const cells=JSON.parse(await fs.readFile(new URL('bom-source-cells.private.json',dir),'utf8'));
for(const v of source.variants){if(v.sheet==='فورسپس'){const book=cells.find(b=>b.sha256===v.sourceSha256);v.productSourceName=book?.sheets.find(s=>s.name===v.sheet)?.rows[1]?.[v.partColumn];}}
const original=new SqliteBinding(fileURLToPath(new URL('dry-run.sqlite',dir)),{readonly:true});
const basis=databaseBasis(original.database),sourceHashes={'کاردکس-مهر-فاینال.pdf':'76900bca3dca0e6766f480736148d3ff4117d05d2e7f7d38b3faae3be1e0cc5b'};
 for(const name of ['bom-source-cells.private.json','bom-variants.private.json'])sourceHashes[name]=createHash('sha256').update(await fs.readFile(new URL(name,dir))).digest('hex');
if(process.argv[2]){const bytes=await fs.readFile(process.argv[2]);sourceHashes.approvedCrosswalk=createHash('sha256').update(bytes).digest('hex');const crosswalk=JSON.parse(bytes);basis.approvedAliases=Object.entries(crosswalk.codeMap).map(([key,code])=>({family:key.split(':')[0],name:key.slice(key.indexOf(':')+1),code}));}
const plan=prepareSourcePlan(basis,source,{sourceHashes});
await fs.writeFile(new URL('bom-canonical-plan.private.json',dir),JSON.stringify(plan,null,2));
// The actor is explicitly a copy-only preparation actor, never an owner identity.
const target=new URL('bom-import-copy-'+Date.now()+'.sqlite',dir);await original.database.backup(fileURLToPath(target));original.close();
const copy=new SqliteBinding(fileURLToPath(target));const result=applySourcePlan(copy.database,plan,plan.planHash,{id:'source-import-copy-test',name:'آزمون محلی ورود مرجع'});
const integrity=copy.database.pragma('integrity_check',{simple:true}),foreignKeys=copy.database.pragma('foreign_key_check');
let repeatRejected=false;try{applySourcePlan(copy.database,plan,plan.planHash,{id:'source-import-copy-test',name:'آزمون محلی'})}catch(e){repeatRejected=e.message==='BOM_IMPORT_ALREADY_APPLIED';}
copy.close();const receipt={copyDatabase:fileURLToPath(target),canonicalResolvedLines:plan.alternatives.reduce((n,a)=>n+a.lines.length,0),draftLines:plan.alternatives.reduce((n,a)=>n+a.draftLines.length,0),provenanceBlocks:plan.alternatives.reduce((n,a)=>n+a.sourceTranscriptions.length,0),...plan.counts,sourceBlocks:plan.sourceBlocks,sourceRows:plan.sourceRows,planHash:plan.planHash,basisHash:plan.basisHash,...result,integrity,foreignKeys,repeatRejected,liveApplied:false};
const missingMap=new Map();for(const x of plan.issues){const alternative=plan.alternatives.find(a=>a.key===x.formulaKey),key=JSON.stringify([alternative?.productCode,x.name,x.reason]);const current=missingMap.get(key)||{productCode:alternative?.productCode,name:x.name||null,reason:x.reason,occurrences:[],approvedQuantity:x.approvedQuantity??null,approval:x.approval??null};current.occurrences.push(x);missingMap.set(key,current);}await fs.writeFile(new URL('bom-missing-map.private.json',dir),JSON.stringify([...missingMap.values()],null,2));
await fs.writeFile(new URL('bom-import-copy-receipt.private.json',dir),JSON.stringify(receipt,null,2));console.log(JSON.stringify({...receipt,drafts:receipt.drafts.length}));
