import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTehranMonthlyCardex,parseTehranMonth} from '../app/lib/tehran-monthly-cardex.mjs';

// Synthetic source packet, isolated from factory master data.
const ref={revisionId:'SYN-BOM',productCode:'SYN-PRODUCT',productName:'محصول آزمایشی',bomName:'SYN-BOM1',notes:'Synthetic approved formula',
 sourceName:'synthetic.pdf #page=1 SYN-BOM1 SHA256='+'a'.repeat(64),
 source:{file:'synthetic.pdf',sha256:'a'.repeat(64),page:1,bom:'SYN-BOM1'},
 lines:[{id:'SYN-LINE',section:'مواد اولیه',item_name:'Synthetic component',item_code:'SYN-PART',catalog_item_id:'SYN-CATALOG',quantity:'2',unit:'عدد',notes:'{"sourceRow":1}'}],
 materials:{PC:{grams:68.02,groups:[{id:'PC-GROUP',sourceRows:[1,2]}]},ABS:{grams:46.8,groups:[{id:'ABS-GROUP',sourceRows:[3,4]}]}}};
function fixture(){return {
 products:[{id:'SYN-P',code:'SYN-PRODUCT',name:'محصول آزمایشی'}],
 revisions:[{id:ref.revisionId,product_id:'SYN-P',revision_no:7,status:'active',bom_name:ref.bomName,source_name:ref.sourceName,notes:ref.notes}],
 lines:ref.lines.map(row=>({...row,bom_revision_id:ref.revisionId})),
 batches:[{id:'SYN-PACK',batch_no:'SYN-PK',product_name:'محصول آزمایشی',bom_revision_id:ref.revisionId,bom_revision_no:7,packed_qty:10,packaging_date:'1405/08/02',status:'ready_carton',source_workflow_record_id:'SYN-WF',source_release_id:'SYN-Q'}],
 workflows:[{id:'SYN-WF',form_type:'production',product_name:'محصول آزمایشی',bom_revision_id:ref.revisionId,bom_revision_no:7,result:'',record_mode:'operational'}],
 releases:[{id:'SYN-Q',source_type:'production',source_record_id:'SYN-WF',item_name:'محصول آزمایشی',status:'received'},
 {id:'SYN-FG',source_type:'packaging',source_record_id:'SYN-PACK',quantity:10,status:'received',received_at:'2026-12-01'}],
 modules:[],details:[],orders:[],moduleOutputs:[],readyAllocations:[],readyEvidence:[],legacyPackingIds:[],routes:[],entities:[],
 injections:[],materialRequests:[],items:[],catalog:[],inspections:[],inspectionLinks:[],recordRevisions:[],waste:[]
};}
const scope=()=>parseTehranMonth(new URLSearchParams('month=1405/08'));
const report=data=>buildTehranMonthlyCardex(data,scope(),[ref]);

test('Tehran month is strict, server-authoritative and exclusive at the month boundary',()=>{
 assert.equal(parseTehranMonth(new URLSearchParams(),new Date('2026-10-22T20:29:59Z')).month,'1405/07');
 assert.equal(parseTehranMonth(new URLSearchParams(),new Date('2026-10-22T20:30:00Z')).month,'1405/08');
 for(const value of ['1405/13','1405/08junk','0x57d/08','1405/8','1405/08&month=1405/09'])assert.throws(()=>parseTehranMonth(new URLSearchParams('month='+value)));
 const data=fixture();
 data.batches.push({...data.batches[0],id:'PREVIOUS',packaging_date:'1405/07/30'}, {...data.batches[0],id:'NEXT',packaging_date:'1405/09/01'});
 assert.deepEqual(report(data).production.map(row=>row.sourceId),['SYN-PACK']);
 data.batches[0].packaging_date='2026-10-22T20:30:00Z';
 assert.equal(report(data).production.length,1);
 data.batches[0].packaging_date='2026-10-22T20:29:59Z';
 assert.equal(report(data).production.length,0);
});

test('pack registration counts once; final QC, counted carton receipt and FG never add production',()=>{
 const data=fixture(),before=JSON.stringify(data),result=report(data);
 assert.equal(result.production.length,1);
 assert.equal(result.production[0].quantity,10);
 assert.equal(result.production[0].PC.kg,0.6802);
 assert.equal(result.production[0].ABS.kg,0.468);
 assert.equal(result.production[0].source.sha256,ref.source.sha256);
 assert.equal(result.totals.production.PC.knownKg,0.6802);
 assert.equal(result.totals.production.PC.totalKg,0.6802);
 assert.equal(result.totals.accountingConsumption.PC.totalKg,null,'missing monthly line disposal evidence is not measured zero');
 assert.equal(JSON.stringify(data),before);
 data.batches[0].status='cancelled';assert.equal(report(data).production.length,0);
});

test('missing, cloned, edited, mismatched or ambiguous recipes remain unknown rather than borrowing active mass',()=>{
 const changes=[
  data=>{data.batches[0].bom_revision_id='CLONED';},
  data=>{data.batches[0].bom_revision_no=8;},
  data=>{data.revisions[0].source_name+='tampered';},
  data=>{data.revisions[0].status='draft';},
  data=>{data.lines[0].quantity='3';},
  data=>{data.lines[0].unit='گرم';},
  data=>{data.lines[0].section='بسته‌بندی';},
  data=>{data.lines[0].notes='{}';},
  data=>{data.lines.push({...data.lines[0],id:'EXTRA'});},
  data=>{data.products[0].code='OTHER';},
  data=>{data.products.push({...data.products[0]});},
 ];
 for(const change of changes){const data=fixture();change(data);const row=report(data).production[0];assert.equal(row.PC.kg,null);assert.equal(row.ABS.kg,null);assert.ok(report(data).issues.length);}
 const data=fixture();data.revisions[0].status='archived';assert.equal(report(data).production[0].PC.kg,0.6802,'historical exact issued revision remains valid');
});

test('explicit zero mass differs from absent material; merged group is multiplied once per product',()=>{
 const zero={...ref,materials:{ABS:{grams:0,groups:[{id:'ZERO',sourceRows:[1]}]}}};
 const result=buildTehranMonthlyCardex(fixture(),scope(),[zero]);
 assert.equal(result.production[0].ABS.kg,0);assert.equal(result.production[0].ABS.status,'known');
 assert.equal(result.production[0].PC.kg,null);assert.equal(result.production[0].PC.status,'unknown');
});

test('ready packing keeps exact evidence; bad primary count, unknown identity and conflicting duplicate event fail closed',()=>{
 const data=fixture();data.batches[0].source_release_id='ready-stock:SYN-STOCK';data.batches[0].source_workflow_record_id='';
 assert.equal(report(data).production[0].PC.kg,null);
 data.readyEvidence.push({packaging_batch_id:'SYN-PACK',product_code:'SYN-PRODUCT'});
 assert.equal(report(data).production[0].PC.kg,0.6802);
 data.batches.push({...data.batches[0]});assert.equal(report(data).production.length,1);
 data.batches[1].packed_qty=9;assert.equal(report(data).production[0].quantity,null);
 for(const quantity of ['',0,-1,'0x10','2.5',Infinity]){const bad=fixture();bad.batches[0].packed_qty=quantity;assert.equal(report(bad).production[0].quantity,null);}
});

test('legacy actual packaging module counts at work date; deferred handoff is WIP and downstream declaration cannot count twice',()=>{
 const data=fixture();data.batches=[];
 data.modules=[{id:'SYN-MOD',work_order:'SYN-ORDER',product_name:'محصول آزمایشی',module_name:'بسته بندی',healthy_count:12,work_date:'1405/08/03',record_mode:'operational'}];
 data.legacyPackingIds=[{id:'SYN-MOD'}];
 data.orders=[{id:'SYN-ORDER-ID',order_code:'SYN-ORDER',product_name:'محصول آزمایشی',bom_revision_id:'SYN-BOM',bom_revision_no:7}];
 data.moduleOutputs=[{module_record_id:'SYN-MOD',workflow_record_id:'SYN-WF'}];
 assert.equal(report(data).production[0].quantity,12);
 assert.equal(report(data).production[0].kind,'legacy-module-packaging');
 data.details=[{record_id:'SYN-MOD',details_json:JSON.stringify({labelsDeferred:{rule:'labels-at-danesh-14050803-v1',source:'Synthetic owner rule',sourceModuleId:'SYN-MOD',deferredInputs:[]}})}];
 assert.equal(report(data).production.length,0);
 const packed=fixture().batches[0];data.batches=[packed];assert.equal(report(data).production.length,1);
 data.details=[];const conflict=report(data);assert.equal(conflict.production.every(row=>row.quantity===null),true);assert.ok(conflict.issues.some(row=>row.code==='PACKAGING_CHAIN_CONFLICT'));
});

test('injection scrap is rejected-piece mass plus runner and purge once; consumption total and aliases are not added',()=>{
 const data=fixture();data.batches=[];
 data.injections=[{id:'SYN-INJ',form_type:'injection',work_date:'1405/08/04',total_count:100,accepted_count:90,scrap_count:10,result:'',injection_material_request_id:'SYN-REQ',material_kg:99}];
 data.details=[{record_id:'SYN-INJ',details_json:JSON.stringify({injection:{consumption:{version:1,pieceWeightGrams:2,cavities:2,shots:50,totalCount:100,partsKg:0.2,rejectMassKg:0.02,runnerScrapKg:0.01,clumpKg:0.03,materialKg:0.24},scrapPartWeightKg:0.02,runnerScrapKg:0.01,clumpKg:0.03,returnedMaterialKg:4,polystyreneKg:5}})}];
 data.materialRequests=[{id:'SYN-REQ',material_item_id:'SYN-RAW'}];data.items=[{id:'SYN-RAW',catalog_item_id:'SYN-PC',unit:'kg'}];data.catalog=[{id:'SYN-PC',code:'PC-121R',base_unit:'kg'}];
 let result=report(data);assert.equal(result.injectionScrap[0].massKg,0.06);assert.equal(result.injectionScrap[0].material,'PC');assert.equal(result.totals.injection.PC.totalKg,0.06);
 data.recordRevisions=[{source_id:'SYN-INJ',before_data:JSON.stringify({scrap_count:99})}];assert.equal(report(data).injectionScrap[0].massKg,0.06);
 data.catalog[0].code='SYN-UNKNOWN';result=report(data);assert.equal(result.injectionScrap[0].material,null);assert.equal(result.injectionScrap[0].massKg,0.06);assert.equal(result.totals.injection.PC.totalKg,null);
 data.catalog[0].code='PC-121R';const parsed=JSON.parse(data.details[0].details_json);parsed.injection.consumption.rejectMassKg=5;data.details[0].details_json=JSON.stringify(parsed);assert.equal(report(data).injectionScrap[0].massKg,null);
 data.injections[0].result='cancelled';assert.equal(report(data).injectionScrap.length,0);
});

test('monthly line scrap preserves raw units and overlap, latest QC and invalidated revisions without inventing a group-to-piece conversion',()=>{
 const data=fixture();
 data.modules=[{id:'SYN-MOD',work_date:'1405/08/03',record_mode:'operational',scrap_count:3,scrap_details:JSON.stringify([{kind:'waste',part:'Synthetic component',count:3,reason:'Synthetic',detail:''}])}];
 data.inspections=[
  {id:'QC-OLD',stage:'in_process',production_date:'1405/08/03',trace_reference:'module-record:SYN-MOD',scrap_details:'[{"partName":"Synthetic component","quantity":9}]'},
  {id:'QC-NEW',stage:'in_process',production_date:'1405/08/03',trace_reference:'module-record:SYN-MOD',scrap_details:'[{"partName":"Synthetic component","quantity":3}]'},
  {id:'QC-VOID',stage:'in_process',production_date:'1405/08/03',scrap_details:'[{"quantity":7}]'},
  {id:'QC-INJ',stage:'injection',production_date:'1405/08/03',rejected_qty:50,scrap_details:'[{"quantity":50}]'}];
 data.inspectionLinks=[{report_id:'SYN-REPORT',operation_name:'SYN-OP',revision:1,inspection_id:'QC-OLD'},{report_id:'SYN-REPORT',operation_name:'SYN-OP',revision:2,inspection_id:'QC-NEW'}];
 data.recordRevisions=[{before_data:JSON.stringify({invalidatedInspectionIds:['QC-VOID']})}];
 const result=report(data);
 assert.deepEqual(result.lineScrap.map(row=>row.sourceId).sort(),['QC-NEW','SYN-MOD']);
 assert.equal(result.lineScrap.every(row=>row.massKg===null&&row.unit==='عدد قطعه'),true);
 assert.equal(result.lineScrap.every(row=>row.overlap===true),true);
 assert.equal(result.totals.line.PC.totalKg,null);assert.equal(result.totals.accountingConsumption.PC.totalKg,null);
});

test('explicit registered injection kilograms stay measured; waste total excludes production and accounting consumption adds it once',()=>{
 const data=fixture();
 data.injections=[{id:'SYN-DIRECT',work_date:'1405/08/04',total_count:10,accepted_count:8,scrap_count:2,injection_material_request_id:'SYN-REQ'}];
 data.details=[{record_id:'SYN-DIRECT',details_json:JSON.stringify({injection:{scrapPartWeightKg:'۰٫۰۲',runnerScrapKg:'٠٫٠١',clumpKg:'0.03',returnedMaterialKg:9,polystyreneKg:8}})}];
 data.materialRequests=[{id:'SYN-REQ',material_item_id:'SYN-RAW'}];data.items=[{id:'SYN-RAW',catalog_item_id:'SYN-PC',unit:'kg'}];data.catalog=[{id:'SYN-PC',code:'PC-121R',base_unit:'kg'}];
 let result=report(data);
 assert.equal(result.injectionScrap[0].massKg,0.06);assert.equal(result.injectionScrap[0].weightBasis,'registered-kg');
 assert.equal(result.policy.monthlyQCIncludesDaily,true);assert.equal(result.policy.monthlyAggregateAddedToDaily,false);assert.equal(result.sourceStatus.monthlyQC,'not_recorded');
 assert.equal(result.totals.dailyWasteSubtotal.PC.knownKg,0.06);assert.equal(result.totals.wasteTotal.PC.knownKg,null);assert.equal(result.totals.wasteTotal.PC.totalKg,null);
 assert.equal(result.totals.accountingConsumption.PC.knownKg,0.7402);assert.equal(result.totals.accountingConsumption.PC.totalKg,null);
 assert.equal('combined' in result.totals,false);
 const direct=JSON.parse(data.details[0].details_json);delete direct.injection.clumpKg;data.details[0].details_json=JSON.stringify(direct);
 result=report(data);assert.equal(result.injectionScrap[0].massKg,null);assert.equal(result.injectionScrap[0].knownMassKg,0.03);
 assert.equal(result.totals.dailyWasteSubtotal.PC.knownKg,0.03);assert.equal(result.totals.wasteTotal.PC.knownKg,null);assert.equal(result.totals.accountingConsumption.PC.knownKg,0.7102);
 for(const invalid of ['',null,-1,'NaN','Infinity','0x10',true,'1e-3',1e9+1]){
  direct.injection.clumpKg=invalid;data.details[0].details_json=JSON.stringify(direct);
  assert.equal(report(data).injectionScrap[0].massKg,null);
 }
 direct.injection={scrapPartWeightKg:0,runnerScrapKg:0,clumpKg:0};data.details[0].details_json=JSON.stringify(direct);
 assert.equal(report(data).injectionScrap[0].massKg,0,'explicit recorded zero differs from absent fields');
});

test('a formula is crossvalidated when present and cannot fall back to contradictory or invalid direct aliases',()=>{
 const data=fixture();data.injections=[{id:'SYN-INJ',work_date:'1405/08/04',total_count:100,accepted_count:90,scrap_count:10,injection_material_request_id:'SYN-REQ'}];
 const injection={consumption:{version:1,pieceWeightGrams:2,cavities:2,shots:50,totalCount:100,partsKg:0.2,rejectMassKg:0.02,runnerScrapKg:0.01,clumpKg:0.03,materialKg:0.24},scrapPartWeightKg:0.02,runnerScrapKg:0.01,clumpKg:0.03};
 data.details=[{record_id:'SYN-INJ',details_json:JSON.stringify({injection})}];
 assert.equal(report(data).injectionScrap[0].massKg,0.06);
 injection.scrapPartWeightKg=0.5;data.details[0].details_json=JSON.stringify({injection});
 assert.equal(report(data).injectionScrap[0].massKg,null);assert.equal(report(data).injectionScrap[0].knownMassKg,0);
 injection.scrapPartWeightKg=0.02;injection.consumption.rejectMassKg=5;data.details[0].details_json=JSON.stringify({injection});
 assert.equal(report(data).injectionScrap[0].massKg,null);
 injection.consumption=null;data.details[0].details_json=JSON.stringify({injection});assert.equal(report(data).injectionScrap[0].massKg,null);
});

test('exact catalog identity can use an arbitrary business code with a full approved material name; similar names or conflicts never classify',()=>{
 const data=fixture();
 data.injections=[{id:'SYN-MAT',work_date:'1405/08/04',scrap_count:2,injection_material_request_id:'SYN-REQ'}];
 data.details=[{record_id:'SYN-MAT',details_json:JSON.stringify({injection:{scrapPartWeightKg:0.02,runnerScrapKg:0.01,clumpKg:0.03}})}];
 data.materialRequests=[{id:'SYN-REQ',material_item_id:'SYN-RAW'}];data.items=[{id:'SYN-RAW',catalog_item_id:'SYN-CAT',unit:'kg'}];data.catalog=[{id:'SYN-CAT',code:'SYN-RAW-CODE',name:'پلی‌کربنات PC 121R',base_unit:'کیلوگرم'}];
 assert.equal(report(data).injectionScrap[0].material,'PC');assert.equal(report(data).totals.injection.PC.totalKg,0.06);
 data.catalog[0].name='  پلی كربنات   PC 121R ';assert.equal(report(data).injectionScrap[0].material,'PC');
 data.catalog[0].name='ABS 757K';assert.equal(report(data).injectionScrap[0].material,'ABS');
 for(const name of ['حلال پلی‌کربنات PC 121R','PC 121R','پلی‌کربنات PC 121R بسته','ABS 757','ABS 757K-X']){data.catalog[0].name=name;assert.equal(report(data).injectionScrap[0].material,null);}
 data.catalog[0].name='ABS 757K';data.catalog[0].code='PC-121R';assert.equal(report(data).injectionScrap[0].material,null);
 data.catalog[0].name='پلی‌کربنات PC 121R';data.catalog[0].code='SYN-RAW-CODE';data.catalog.push({...data.catalog[0],id:'SYN-SECOND',code:'SYN-OTHER-CODE'});
 assert.equal(report(data).injectionScrap[0].material,'PC','a duplicate name with a pinned catalog ID is not an ambiguous record');
 data.catalog[1].code='SYN-RAW-CODE';assert.equal(report(data).injectionScrap[0].material,null);
 data.catalog.pop();data.catalog[0].code='';assert.equal(report(data).injectionScrap[0].material,null);
 data.catalog[0].code='SYN-RAW-CODE';data.items[0].unit='عدد';assert.equal(report(data).injectionScrap[0].material,null);
 data.items[0].unit='kg';data.items[0].catalog_item_id='MISSING';assert.equal(report(data).injectionScrap[0].material,null);
});

test('approved non-target injection materials remain explicit outside PC/ABS and never make target-only scrap totals unknown',()=>{
 const data=fixture();data.injections=[{id:'SYN-PC-INJ',work_date:'1405/08/04',injection_material_request_id:'SYN-PC-REQ'},{id:'SYN-POM-INJ',work_date:'1405/08/04',injection_material_request_id:'SYN-POM-REQ'}];
 data.details=data.injections.map(row=>({record_id:row.id,details_json:JSON.stringify({injection:{scrapPartWeightKg:0.02,runnerScrapKg:0.01,clumpKg:0.03}})}));
 data.materialRequests=[{id:'SYN-PC-REQ',material_item_id:'SYN-PC-ITEM'},{id:'SYN-POM-REQ',material_item_id:'SYN-POM-ITEM'}];
 data.items=[{id:'SYN-PC-ITEM',catalog_item_id:'SYN-PC-CAT',unit:'kg'},{id:'SYN-POM-ITEM',catalog_item_id:'SYN-POM-CAT',unit:'kg'}];
 data.catalog=[{id:'SYN-PC-CAT',code:'SYN-RAW-PC',name:'پلی‌کربنات PC 121R',base_unit:'kg'},{id:'SYN-POM-CAT',code:'SYN-RAW-POM',name:'POM Customized',base_unit:'kg'}];
 let result=report(data);assert.equal(result.injectionScrap[1].material,'OTHER');assert.equal(result.injectionScrap[1].massKg,0.06);assert.ok(result.injectionScrap[1].reason);
 assert.equal(result.totals.injection.PC.totalKg,0.06);assert.equal(result.totals.injection.ABS.totalKg,0);
 assert.equal(result.issues.some(row=>row.code==='INJECTION_SCRAP_UNKNOWN'),false);
 data.catalog[1].code='POM-C';data.catalog[1].name='LDPE MG70';result=report(data);assert.equal(result.injectionScrap[1].material,null,'different approved non-target grades still conflict');
});

test('normal, ready and legacy packaging cannot borrow a canonical BOM while their source product labels conflict',()=>{
 const normal=fixture();normal.batches[0].product_name='محصول دیگر';normal.releases[0].item_name='محصول دیگر';normal.workflows[0].product_name='محصول دیگر';
 assert.equal(report(normal).production[0].PC.kg,null);assert.ok(report(normal).issues.some(row=>row.code==='PRODUCT_IDENTITY_CONFLICT'));
 const workflow=fixture();workflow.workflows[0].product_name='محصول دیگر';assert.equal(report(workflow).production[0].PC.kg,null);
 const order=fixture();order.workflows[0].work_order_code='SYN-ORDER';order.orders=[{id:'SYN-O',order_code:'SYN-ORDER',product_name:'محصول دیگر',bom_revision_id:'SYN-BOM',bom_revision_no:7}];
 assert.equal(report(order).production[0].PC.kg,null);
 const ready=fixture();ready.batches[0].source_release_id='ready-stock:SYN-I';ready.batches[0].source_workflow_record_id='';ready.readyEvidence=[{packaging_batch_id:'SYN-PACK',product_code:'SYN-PRODUCT'}];ready.batches[0].product_name='محصول دیگر';
 assert.equal(report(ready).production[0].PC.kg,null);
 const legacy=fixture();legacy.batches=[];legacy.releases=[];legacy.modules=[{id:'SYN-MOD',work_order:'SYN-ORDER',product_name:'محصول دیگر',healthy_count:12,work_date:'1405/08/03',record_mode:'operational'}];legacy.legacyPackingIds=[{id:'SYN-MOD'}];legacy.orders=[{id:'SYN-O',order_code:'SYN-ORDER',product_name:'محصول آزمایشی',bom_revision_id:'SYN-BOM',bom_revision_no:7}];
 assert.equal(report(legacy).production[0].PC.kg,null);assert.equal(report(legacy).production[0].productCode,null);
 const renamed=fixture();renamed.products[0].name='نام جدید محصول';assert.equal(report(renamed).production[0].PC.kg,0.6802,'frozen source product label is evidence for a historical rename');
 assert.equal(buildTehranMonthlyCardex(renamed,scope(),[{...ref,productName:undefined}]).production[0].PC.kg,null);
});

test('invalid dates are explicit partial scope; greater than 200 packaging records are not silently truncated',()=>{
 const data=fixture();data.batches=Array.from({length:301},(_,i)=>({...data.batches[0],id:'SYN-'+i}));
 let result=report(data);assert.equal(result.production.length,301);assert.equal(result.totals.production.PC.knownKg,204.7402);
 data.batches.push({...data.batches[0],id:'BAD-DATE',packaging_date:'1405/08/31'});
 result=report(data);assert.ok(result.issues.some(row=>row.code==='INVALID_OPERATION_DATE'));assert.equal(result.partial,true);
 assert.equal(result.totals.production.PC.totalKg,null,'unassigned month cannot produce an authoritative total');
 assert.equal(result.totals.production.PC.knownKg,204.7402);
 data.batches=[{...data.batches[0],packaging_date:'2026-02-30T01:00:00Z'}];
 assert.ok(report(data).issues.some(row=>row.code==='INVALID_OPERATION_DATE'));
});

test('orphan downstream packaging evidence prevents a falsely complete zero without becoming another production event',()=>{
 const data=fixture();data.batches=[];
 const result=report(data);assert.equal(result.production.length,0);
 assert.ok(result.issues.some(row=>row.code==='PACKAGING_EVENT_MISSING'));
 assert.equal(result.totals.production.PC.totalKg,null);
 data.releases=[{id:'SYN-LEGACY',source_type:'module_stapler_packaging',source_record_id:'MISSING',quantity:10,status:'received'}];
 assert.equal(report(data).totals.production.ABS.totalKg,null);
});

test('malformed deferred provenance cannot be interpreted as historical complete packaging',()=>{
 const data=fixture();data.batches=[];
 data.modules=[{id:'SYN-MOD',work_order:'SYN-ORDER',healthy_count:12,work_date:'1405/08/03',record_mode:'operational'}];
 data.legacyPackingIds=[{id:'SYN-MOD'}];data.details=[{record_id:'SYN-MOD',details_json:'"invalid-scalar"'}];
 const result=report(data);assert.equal(result.production[0].quantity,null);assert.equal(result.production[0].PC.kg,null);
});

test('packaging source warnings stay inside the requested Tehran month',()=>{
 const data=fixture();
 data.batches.push({...data.batches[0],id:'ABAN-BAD',batch_no:'ABAN-BAD',packaging_date:'1405/08/02',source_workflow_record_id:'MISSING',source_release_id:'MISSING'});
 const mehr=buildTehranMonthlyCardex(data,parseTehranMonth(new URLSearchParams('month=1405/07')),[ref]);
 assert.equal(mehr.issues.some(row=>row.sourceId==='ABAN-BAD'),false);
 assert.equal(mehr.production.some(row=>row.sourceId==='ABAN-BAD'),false);
 const aban=buildTehranMonthlyCardex(data,parseTehranMonth(new URLSearchParams('month=1405/08')),[ref]);
 assert.equal(aban.issues.some(row=>row.sourceId==='ABAN-BAD'&&row.code==='PACKAGING_SOURCE_UNKNOWN'),true);
});
