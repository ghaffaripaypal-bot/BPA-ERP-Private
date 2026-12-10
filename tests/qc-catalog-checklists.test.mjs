import test from 'node:test';
import assert from 'node:assert/strict';
import sources from '../app/data/qc-source-templates.json' with {type:'json'};
import {qcPartChoices} from '../app/lib/qc-entry.mjs';
import {resolveQcTemplate} from '../app/lib/qc-workspace.mjs';
import {qcCatalogChecklistScope} from '../app/lib/qc-catalog-checklists.mjs';
import {makeQcCatalogChecklistFixture} from './helpers/qc-catalog-checklist-fixture.mjs';

const apiUrl = 'http://localhost/api/qc-inspections';
const read = (fixture,query='')=>fixture.GET(new Request(apiUrl+query));
const post = (fixture,body,key)=>fixture.POST(new Request(apiUrl,{
  method:'POST',headers:{'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(body),
}));
const install = ()=>({action:'install-catalog-checklists',requestId:crypto.randomUUID()});
const byReference = key => sources.find(source=>source.key.startsWith(key));
async function expectStatus(response,status){
  assert.equal(response.status,status,await response.clone().text());
  return response.json();
}

test('the corrected references retain both shaft sources and only the authorized catalog codes',()=>{
  const shafts = sources.filter(r=>r.entityCode==='ET004'&&r.stage==='imported');
  assert.equal(shafts.length,1);
  assert.deepEqual(shafts[0].parameters.map(r=>r.specification),[
    'مطابق نمونه شاهد','صاف‌بودن شفت','17.60 cm ±0.2','1.64mm± 0.1','2.95 mm ± 0.2','مونتاژ تیغ روی شفت',
  ]);
  assert.equal(shafts[0].source.sha256,'cffda9d2ff96f6b7b2725d29fe49e6d93596d6876b8f324b03ce04c21d49e96d');
  assert.equal(shafts[0].mergedSources[0].sha256,'e89ddc86ed6180feda3bc9bbbfdb2a1b54ed703ed0978b5fc470798464325f89');
  assert.deepEqual(shafts[0].importIssues,[]);
  for(const [key,code,length] of [['c5b882d8','ET011',4],['7d352d0b','ET027',5],['aed4d034','ES010',4],['c2fac109','ES016',5]]){
    const ref=byReference(key);
    assert.deepEqual([ref.entityCode,ref.stage,ref.importIssues,ref.parameters.length],[code,'injection',[],length]);
    assert.equal(sources.filter(r=>r.stage==='injection'&&r.entityCode===code).length,1);
  }
  assert.equal(byReference('7ea4f60a'),undefined);
  assert.equal(byReference('f78d1827'),undefined);
  assert.equal(byReference('9ead89e7').entityCode,'ET015');
  assert.deepEqual(sources.filter(r=>r.entityCode==='ET036').map(r=>[r.stage,r.parameters.length]),[['imported',5],['incoming',4]]);
  const moved=sources.filter(r=>['EC010','ES029','EHL002','EC015','ET049'].includes(r.entityCode));
  assert.equal(moved.length,5);
  assert.ok(moved.every(r=>r.stage==='imported'&&r.parameters.length>1));
  assert.equal(qcCatalogChecklistScope.length,66);
  assert.equal(new Set(qcCatalogChecklistScope.map(r=>r.code)).size,66);
  for(const stage of ['imported','injection'])assert.equal(qcCatalogChecklistScope.filter(r=>r.stage===stage&&r.layout.catalogChecklist==='simple').length,28);
  assert.ok(!qcCatalogChecklistScope.some(r=>['ET035','ET043','ET036','ES060'].includes(r.code)));
});

test('owner activation keeps an approved matching template and the previous inspection while all 66 target parts resolve',async t=>{
  const fixture = await makeQcCatalogChecklistFixture();
  t.after(fixture.close);
  const {db,catalogId,setUser}=fixture;
  const before = db.prepare("SELECT * FROM qc_inspection_results WHERE inspection_id='QC-CATALOG-OLD'").all();
  const prior = db.prepare("SELECT * FROM qc_templates WHERE id='PRIOR-ES016'").get();
  const priorMovedItems = db.prepare("SELECT * FROM qc_template_items WHERE template_id='PRIOR-ES029'").all();
  for(const role of ['reader','inspector','qaApprover']){
    setUser(role);
    const workspace=await expectStatus(await read(fixture),200);
    assert.equal(workspace.permissions.canInstallCatalogChecklists,false,role);
    await expectStatus(await post(fixture,install()),403);
  }
  setUser('owner');
  assert.equal((await expectStatus(await read(fixture),200)).permissions.canInstallCatalogChecklists,true);
  const action=install();
  const result=await expectStatus(await post(fixture,action),201);
  assert.equal(result.entityId,'qc-catalog-card7');
  assert.equal(result.templates.filter(row=>row.id.startsWith('QCT-CARD7-')).length,65);
  assert.equal((await expectStatus(await post(fixture,action),200)).replayed,true);
  await expectStatus(await post(fixture,install()),409);
  assert.deepEqual(db.prepare("SELECT * FROM qc_templates WHERE id='PRIOR-ES016'").get(),prior);
  assert.deepEqual(db.prepare("SELECT * FROM qc_template_items WHERE template_id='PRIOR-ES029'").all(),priorMovedItems);
  assert.equal(db.prepare("SELECT is_active AS active FROM qc_templates WHERE id='PRIOR-ES029'").get().active,0);
  assert.equal(db.prepare("SELECT source_template_id AS id FROM qc_template_versions WHERE template_id='QCT-CARD7-ES029'").get().id,'PRIOR-ES029');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE action='approve_catalog_checklist'").get().n,65);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE action='set_template_active' AND entity_id LIKE 'PRIOR-%'").get().n,4);
  assert.deepEqual(db.prepare("SELECT * FROM qc_inspection_results WHERE inspection_id='QC-CATALOG-OLD'").all(),before);

  const workspace=await expectStatus(await read(fixture,'?workspace=1'),200);
  assert.equal(workspace.permissions.canInstallCatalogChecklists,false);
  for(const stage of ['imported','injection']){
    const choices=qcPartChoices(workspace.lookups.catalog,workspace.templates,sources,stage);
    for(const row of qcCatalogChecklistScope.filter(row=>row.stage===stage)){
      const allChoices=choices.filter(choice=>choice.code.toUpperCase()===row.code);
      assert.deepEqual(allChoices.map(choice=>choice.id),[catalogId(row.code)],row.code);
      const {template}=resolveQcTemplate(workspace.templates,{stage,catalogItemId:catalogId(row.code)});
      assert.equal(template?.items.length,row.items.length,row.code);
    }
  }
  const oldHistory=await expectStatus(await read(fixture,'?history=1&stage=imported'),200);
  assert.deepEqual(oldHistory.inspections.map(i=>[i.templateId,i.invoiceNo,i.lotNumber]),[['PRIOR-ET004','0009-OLD','OLD-LOT']]);
});

test('catalog identity drift or a paused approved definition rolls back the complete activation',async t=>{
  const missing=await makeQcCatalogChecklistFixture({missingCode:'ET008'});
  t.after(missing.close);
  const ambiguous=await makeQcCatalogChecklistFixture({ambiguousCode:'ET008'});
  t.after(ambiguous.close);
  const inactive=await makeQcCatalogChecklistFixture();
  t.after(inactive.close);
  inactive.db.prepare("UPDATE qc_templates SET is_active=0 WHERE id='PRIOR-ES016'").run();
  for(const [fixture,error] of [[missing,/کاتالوگ فعال/],[ambiguous,/یکتا/],[inactive,/متوقف/]]){
    const result=await expectStatus(await post(fixture,install()),409);
    assert.match(result.error,error);
    for(const sql of [
      "SELECT COUNT(*) AS n FROM qc_templates WHERE id LIKE 'QCT-CARD7-%'",
      "SELECT COUNT(*) AS n FROM qc_definition_requests WHERE action='install-catalog-checklists'",
      "SELECT COUNT(*) AS n FROM audit_events WHERE action='approve_catalog_checklist'",
    ])assert.equal(fixture.db.prepare(sql).get().n,0);
  }
});

test('operator saves approved imported and injection checklists with the receipt, rejects invalid supplier, and replays one write',async t=>{
  const fixture=await makeQcCatalogChecklistFixture();
  t.after(fixture.close);
  const {db,catalogId,setUser}=fixture;
  setUser('owner');
  const applied=await expectStatus(await post(fixture,install()),201);
  const payload=(code,stage,extra)=>({
    action:'inspect-entity',stage,catalogItemId:catalogId(code),invoiceNo:'00021/ق',lotNumber:'LOT-21',
    productionDate:'1405/09/20',receivedQty:20,sampleSize:2,acceptedQty:2,rejectedQty:0,
    visits:[{inspectionDate:'1405/09/20',inspectionTime:'08:30',sampleSize:2}],
    results:applied.templates.find(row=>row.id==='QCT-CARD7-'+code).items.map(item=>({templateItemId:item.id,visitNo:0,status:'pass'})),...extra,
  });
  const supplierName='تأمین‌کننده آزمایشی';
  const imported=payload('ET034','imported',{supplierName});
  const injected=payload('ET008','injection',{
    invoiceNo:'00022',sourceMachine:'QC-MACHINE',sourceMold:'QC-MOLD',sourceMaterial:'QC-MATERIAL',
    sourceOperatorPersonnelId:'QC-CATALOG-OP',acceptedQty:1,rejectedQty:1,
    results:[{templateItemId:'QCT-CARD7-ET008:0',visitNo:0,status:'fail'}],
  });
  setUser('reader');
  await expectStatus(await post(fixture,imported,crypto.randomUUID()),403);
  setUser('inspector');
  await expectStatus(await post(fixture,{...imported,supplierName:'نام ثبت‌نشده'},crypto.randomUUID()),400);
  const requestId=crypto.randomUUID();
  const concurrent=await Promise.all([post(fixture,imported,requestId),post(fixture,imported,requestId)]);
  assert.deepEqual(concurrent.map(response=>response.status).sort(),[200,201]);
  const replay=concurrent.find(response=>response.status===200);
  assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
  await expectStatus(await post(fixture,{...imported,invoiceNo:'00023'},requestId),409);
  await expectStatus(await post(fixture,injected,crypto.randomUUID()),201);
  const moved=payload('EC010','imported',{supplierName,invoiceNo:'00023'});
  await expectStatus(await post(fixture,moved,crypto.randomUUID()),201);

  db.prepare(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,supplier,current_qty)
    VALUES ('QC-LINKED-SUPPLIER','QC-CATALOG-W',?,'TEST','تأمین‌کننده همین قطعه',10)`).run(catalogId('ET034'));
  await expectStatus(await post(fixture,{...imported,invoiceNo:'00024'},crypto.randomUUID()),400);
  await expectStatus(await post(fixture,{...imported,invoiceNo:'00024',supplierName:'تأمین‌کننده همین قطعه'},crypto.randomUUID()),201);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM qc_inspections WHERE invoice_no='00021/ق'").get().n,1);
  assert.equal(db.prepare("SELECT current_qty AS qty FROM inventory_items WHERE id='QC-SUPPLIER-STOCK'").get().qty,15);
  const injectionHistory=await expectStatus(await read(fixture,'?history=1&stage=injection'),200);
  assert.deepEqual(injectionHistory.inspections.map(i=>[i.invoiceNo,i.lotNumber,i.results[0].status]),[['00022','LOT-21','fail']]);
  const importedHistory=await expectStatus(await read(fixture,'?history=1&stage=imported'),200);
  assert.deepEqual(importedHistory.inspections.map(i=>i.invoiceNo).sort(),['00021/ق','00023','00024','0009-OLD']);
});
