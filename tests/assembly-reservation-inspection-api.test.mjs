import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {flowFixture} from './fixtures/flow-report-data.mjs';

const moduleUrl=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const flowUser=(id,canExport=0)=>({id,roleTitle:'مدیر',permissions:[{viewId:'reports',canView:1},{viewId:'reports:flow',canView:1,canExport}]});
let reads=0,user=flowUser('usr-milad-zamani',1),snapshot;
globalThis.__reservationReadTest={get user(){return user;},get snapshot(){reads++;return structuredClone(snapshot);}};
function fixture(){
  reads=0;user=flowUser('usr-milad-zamani',1);snapshot=flowFixture();
  snapshot.warehouses.push({id:'A',code:'WH-ASSEMBLY',name:'مونتاژ آزمون',is_active:1});
  snapshot.items.push({id:'A1',warehouse_id:'A',catalog_item_id:'C',item_name:'قطعه آزمون',unit:'عدد',current_qty:20});
  snapshot.catalog=[{id:'C',code:'PART-TEST',name:'قطعه آزمون',base_unit:'عدد',is_active:1}];
  snapshot.reservations=[{id:'R',source_type:'production_order',source_id:'O',warehouse_id:'A',catalog_item_id:'C',item_name:'قطعه آزمون',quantity:8,fulfilled_qty:2,status:'active'}];
  snapshot.allocations=[{reservation_id:'R',item_id:'A1',unit:'عدد',kind:'raw',entity_key:'',bom_revision_id:'B'}];
}
async function route(){
  const root=new URL('../',import.meta.url);
  let source=readFileSync(new URL('app/api/flow-report/route.ts',root),'utf8');
  source=source.replace("'../../../db'",JSON.stringify(moduleUrl('export const getD1=()=>({});')))
    .replace("'../../../db/auth'",JSON.stringify(moduleUrl('export async function requireSessionUser(){if(!globalThis.__reservationReadTest.user)throw Error("AUTH_REQUIRED");return globalThis.__reservationReadTest.user;}')))
    .replace("'../../lib/flow-report-data.mjs'",JSON.stringify(moduleUrl('export const readFlowSnapshot=async()=>globalThis.__reservationReadTest.snapshot;')));
  source=source.replace(/from '(\.\.\/\.\.\/lib\/[^']+)'/g,(_,path)=>'from '+JSON.stringify(new URL(path,new URL('app/api/flow-report/route.ts',root)).href));
  return import(moduleUrl(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}

test('owner receives report and exact reservation identities from one existing source read',async()=>{
  fixture();const api=await route(),response=await api.GET(new Request('http://test/api/flow-report?reservationDetails=assembly'));
  assert.equal(response.status,200);assert.match(response.headers.get('Cache-Control'),/no-store/);
  const result=await response.json();assert.equal(reads,1);assert.ok(result.report);
  assert.equal(result.reservationInspection.assemblyReservations[0].sourceId,'O');
  assert.equal(result.reservationInspection.orders[0].releaseEligible,true);
});

test('normal report output remains unchanged and does not disclose detailed bindings by default',async()=>{
  fixture();const response=await(await route()).GET(new Request('http://test/api/flow-report'));
  const result=await response.json();assert.equal(response.status,200);assert.ok(result.report);assert.equal('reservationInspection' in result,false);assert.equal(reads,1);
});
test('delegated report view does not grant export or reservation inspection',async()=>{
  fixture();const api=await route();
  user=flowUser('delegate');
  assert.equal((await api.GET(new Request('http://test/api/flow-report?purpose=export'))).status,403);
  assert.equal((await api.GET(new Request('http://test/api/flow-report?reservationDetails=assembly'))).status,403);
  assert.equal(reads,0);
  assert.equal((await api.GET(new Request('http://test/api/flow-report'))).status,200);
  user=flowUser('delegate',1);
  assert.equal((await api.GET(new Request('http://test/api/flow-report?purpose=export'))).status,200);
});

test('anonymous and other broad roles cannot read bindings or trigger any business read',async()=>{
  fixture();const api=await route();
  for(const candidate of [null,{id:'usr-abdoli',roleTitle:'برنامه‌ریزی'},{id:'broad',roleTitle:'مدیر کارخانه'}]){
    user=candidate;const response=await api.GET(new Request('http://test/api/flow-report?reservationDetails=assembly'));
    assert.equal(response.status,candidate?403:401);assert.equal(reads,0);
  }
});

test('filtered or unknown inspection modes are rejected before reading, never labelled complete',async()=>{
  fixture();const api=await route();
  for(const query of ['reservationDetails=assembly&product=TEST','reservationDetails=assembly&from=1405%2F01%2F01','reservationDetails=other']){
    const response=await api.GET(new Request('http://test/api/flow-report?'+query));assert.equal(response.status,400);assert.equal(reads,0);
  }
});

test('incomplete source snapshots do not return a partial successful inspection',async()=>{
  fixture();delete snapshot.allocations;const response=await(await route()).GET(new Request('http://test/api/flow-report?reservationDetails=assembly'));
  assert.equal(response.status,409);const data=await response.json();assert.match(data.error,/SNAPSHOT_INCOMPLETE/);assert.equal('report' in data,false);
});
