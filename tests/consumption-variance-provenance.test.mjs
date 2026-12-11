import test from 'node:test';
import assert from 'node:assert/strict';
import {monthlyFixture} from './fixtures/monthly-product-api.mjs';
import {seedVarianceProvenance} from './fixtures/consumption-variance-provenance.mjs';

function fixture(t) {
  const local=monthlyFixture();
  t.after(() => local.close());
  const cases=seedVarianceProvenance(local.raw);
  const route=local.load(new URL('../app/api/consumption-variance/route.ts',import.meta.url));
  const get=async (kind,session='SYN-owner') => {
    const {orderId,lineId}=cases[kind];
    const response=await route.GET(local.request('/api/consumption-variance?orderId='+orderId,{},session));
    const data=await response.json();
    return {status:response.status,cache:response.headers.get('Cache-Control'),data,row:data.report?.rows.find(row=>row.bomLineId===lineId)};
  };
  return {...local,cases,get};
}

function assertUnknown(row,reason) {
  assert.deepEqual([row.status,row.actualQty,row.varianceQty,row.variancePercent],
    ['unknown_actual',null,null,null]);
  assert.equal(row.actualUnknownReason,reason);
}

test('reconciled independent movements total 100 + 12 − 2 in the real report',async t=>{
  const f=fixture(t);
  const {status,row}=await f.get('independent');
  assert.equal(status,200);
  assert.deepEqual([row.actualQty,row.varianceQty,row.variancePercent,row.status],[110,100,1000,'over']);
});

test('same explicit persisted movement counts once in the real report',async t=>{
  const f=fixture(t);
  const {status,row}=await f.get('shared');
  assert.equal(status,200);
  assert.deepEqual([row.actualQty,row.varianceQty,row.status],[107,97,'over']);
});

test('a same-name, same-lot old request without proven movements leaves both documents visible to an allowed role',async t=>{
  const f=fixture(t);
  const {status,row}=await f.get('historical');
  assert.equal(status,200);
  assertUnknown(row,'provenance');
  const sources=row.actualSources;
  assert.deepEqual(sources.map(source=>[source.kind,source.quantity]).sort(),
    [['receipt',100],['request',-2],['request',12]]);
  const receipt=sources.find(source=>source.kind==='receipt');
  const request=sources.find(source=>source.kind==='request');
  assert.equal(request.documentLabel,f.cases.historical.requestNo);
  assert.ok(receipt.documentLabel);
  const moduleLink=new URL(receipt.href,'https://synthetic.invalid');
  assert.equal(moduleLink.searchParams.get('view'),'module');
  assert.equal(moduleLink.searchParams.get('moduleRecord'),f.cases.historical.moduleId);
  const link=new URL(request.href,'https://synthetic.invalid');
  assert.equal(link.searchParams.get('view'),'cleanroom-requests');
  assert.equal(link.searchParams.get('cleanroom'),f.cases.historical.requestId);
});

test('a report-only role receives no source quantity, unit, label, link or source identifiers',async t=>{
  const f=fixture(t);
  const {status,row,data,cache}=await f.get('historical','SYN-variance-only');
  assert.equal(status,200);
  assertUnknown(row,'provenance');
  assert.equal(cache,'private, no-store');
  assert.doesNotMatch(JSON.stringify(data.report),/عنوان داخلی سند قدیمی/);
  assert.deepEqual([data.report.summary.unknownActual,data.report.summary.over,data.report.summary.under],[1,0,0]);
  const sources=row.actualSources;
  assert.equal(sources.length,2);
  assert.deepEqual([...new Set(sources.map(source=>source.kind))].sort(),['receipt','request']);
  for(const source of sources) {
    assert.equal(source.quantity,null);
    assert.equal(source.restricted,true);
    assert.ok(!source.unit);
    assert.ok(!source.documentLabel);
    assert.ok(!source.href);
    assert.ok(Object.keys(source).every(key=>['kind','quantity','unit','restricted'].includes(key)));
  }
  const denied=await f.get('historical','SYN-other');
  assert.equal(denied.status,403);
  assert.ok(!denied.data.report);
  const unauthenticated=await f.get('historical','');
  assert.equal(unauthenticated.status,401);
  assert.ok(!unauthenticated.data.report);
});

test('a missing unit approval, incompatible material identity or wrong pinned BOM leaves actual unknown',async t=>{
  const f=fixture(t);
  assertUnknown((await f.get('unit')).row,'unit');
  assertUnknown((await f.get('identity')).row,'identity');
  const request=f.cases.independent;
  f.raw.prepare("UPDATE cleanroom_material_requests SET bom_revision_id='REV-SYN-SHARED' WHERE id=?").run(request.requestId);
  assertUnknown((await f.get('independent')).row,'identity');
});

test('a catalog-specific approved incoming conversion compares in the same unit',async t=>{
  const f=fixture(t);
  const {status,row}=await f.get('converted');
  assert.equal(status,200);
  assert.deepEqual([row.unit,row.actualQty,row.status],['رول',0.011,'under']);
});

test('similar signed ledger with wrong reference, missing return, or duplicate candidate stays unknown',async t=>{
  const f=fixture(t);
  const request=f.cases.independent;
  f.raw.prepare("UPDATE inventory_movements SET reference_no='WRONG' WHERE id=?").run(request.takeMovementId);
  assertUnknown((await f.get('independent')).row,'provenance');
  f.raw.prepare('UPDATE inventory_movements SET reference_no=? WHERE id=?').run(request.workflowId,request.takeMovementId);
  f.raw.prepare("UPDATE inventory_movements SET movement_type='adjustment' WHERE id='RETURN-SYN-INDEPENDENT'").run();
  assertUnknown((await f.get('independent')).row,'provenance');
  f.raw.prepare("UPDATE inventory_movements SET movement_type='production_consume' WHERE id='RETURN-SYN-INDEPENDENT'").run();
  f.raw.prepare("INSERT INTO inventory_movements (id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) SELECT 'DUPLICATE',movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name FROM inventory_movements WHERE id=?").run(request.takeMovementId);
  assertUnknown((await f.get('independent')).row,'provenance');
});

test('a receipt with a positive ledger movement cannot prove a withdrawal',async t=>{
  const f=fixture(t);
  const receipt=f.cases.independent;
  f.raw.prepare("UPDATE inventory_movements SET quantity=100 WHERE id=?").run(receipt.receiptMovementId);
  assertUnknown((await f.get('independent')).row,'provenance');
});

test('an optional historical reversal without a movement link leaves coexisting receipts unresolved',async t=>{
  const f=fixture(t);
  const c=f.cases.shared;
  f.raw.prepare(`INSERT INTO production_consumption_receipts
    (id,record_id,source_type,revision,policy,status,reason,message,actor_id,actor_name)
    VALUES('PC-REVERSE',?,'module',2,'if_available','reversed','compensated','برگشت آزمایشی','usr-milad-zamani','آزمایش')`).run(c.moduleId);
  f.raw.prepare(`INSERT INTO inventory_movements
    (id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name)
    SELECT 'PC-RETURN',movement_type,warehouse_id,item_id,item_name,unit,-quantity,lot_number,movement_date,reference_no,'برگشت آزمایشی',created_by_user_id,created_by_name
    FROM inventory_movements WHERE id=?`).run(c.receiptMovementId);
  f.raw.prepare(`INSERT INTO production_consumption_lines
    (id,receipt_id,item_id,warehouse_id,item_name,unit,quantity,lot_number,catalog_item_id,movement_id)
    SELECT 'PCL-REVERSE','PC-REVERSE',item_id,warehouse_id,item_name,unit,quantity,lot_number,catalog_item_id,'PC-RETURN'
    FROM production_consumption_lines WHERE movement_id=?`).run(c.receiptMovementId);
  f.raw.prepare(`INSERT INTO assembly_consumptions
    (id,workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,quantity,created_by_user_id,created_by_name)
    SELECT 'PCASC-REVERSE',workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,-quantity,created_by_user_id,created_by_name
    FROM assembly_consumptions WHERE id=?`).run('TAKE-'+c.orderId);
  assertUnknown((await f.get('shared')).row,'provenance');
});
