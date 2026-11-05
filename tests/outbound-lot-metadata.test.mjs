import test from 'node:test';
import assert from 'node:assert/strict';
import {buildOutboundLotState,sortOutboundLots,outboundLotSummary} from '../app/lib/outbound-lot-metadata.mjs';

const item=(id,warehouse='W',lot='LOT')=>({id,warehouse_id:warehouse,catalog_item_id:'C',item_name:'Part',unit:'عدد',lot_number:lot,created_at:'2026-01-02 12:00:00'});
const movement=(id,itemId,warehouse,ref,quantity=10,type='in')=>({id,item_id:itemId,warehouse_id:warehouse,item_name:'Part',unit:'عدد',lot_number:'LOT',reference_no:ref,quantity,movement_type:type});
const release=(id='Q',extra={})=>({id,release_no:id,target_warehouse_id:'W',item_name:'Part',unit:'عدد',lot_number:'LOT',quantity:10,status:'received',qc_status:'qc_rejected',...extra});
const transfer=(id,source,target,sourceItem,extra={})=>({id,transfer_no:id,source_warehouse_id:source,target_warehouse_id:target,item_id:sourceItem,item_name:'Part',unit:'عدد',lot_number:'LOT',quantity:10,status:'received',qc_status:'pending',...extra});
const snapshot=()=>({items:[],movements:[],releases:[],transfers:[],inspections:[],ncrs:[],counts:[],handoffs:[],injectionReceipts:[],injectionHandoffs:[],workflows:[]});
const metadata=(data,id)=>buildOutboundLotState(data).metadata.get(id);
function received(){const data=snapshot();data.items=[item('A'),item('B')];data.movements=[movement('M','A','W','Q')];data.releases=[release()];return data;}

test('WH03 QC belongs to the exact positive physical receipt, never a colliding text Lot',()=>{
  const data=received();assert.equal(metadata(data,'A').blocked,true);assert.equal(metadata(data,'B').blocked,false);
  assert.equal(metadata(data,'B').qcStatus,'unknown');assert.deepEqual(metadata(data,'A').sources,[{kind:'release',id:'Q',status:'qc_rejected'}]);
  for(const [field,value] of [['warehouse_id','OTHER'],['item_name','Other'],['unit','بسته'],['lot_number','OTHER'],['reference_no','OTHER']]){
    const changed=structuredClone(data);changed.movements[0][field]=value;assert.equal(metadata(changed,'A').blocked,false,field);
  }
  const changed=structuredClone(data);changed.movements[0].item_id='B';assert.equal(metadata(changed,'A').blocked,false);assert.equal(metadata(changed,'B').blocked,true);
});

test('WH03 blank Lot alone remains usable while an exact blank-Lot rejected receipt is blocked',()=>{
  const data=received();data.items.forEach(row=>row.lot_number='');data.movements[0].lot_number='';data.releases[0].lot_number='';
  assert.equal(metadata(data,'A').blocked,true);assert.equal(metadata(data,'B').blocked,false);
});

test('WH03 blank document references never identify an unrelated release by coincidence',()=>{
  const data=received();data.releases[0].release_no='';data.movements[0].reference_no='';assert.equal(metadata(data,'A').blocked,false);
});

test('WH03 only current received, unreversed release authority contributes QC',()=>{
  for(const status of ['cancelled','voided','pending_qc']){const data=received();data.releases[0].status=status;assert.equal(metadata(data,'A').blocked,false,status);}
  const data=received();data.movements.push(movement('REV','A','W','Q',-10));assert.equal(metadata(data,'A').blocked,false);
  const mixed=received();mixed.releases.push(release('P',{qc_status:'pending_qc'}));mixed.movements.push(movement('P-IN','A','W','P'));
  assert.equal(metadata(mixed,'A').blocked,true,'a merged physical row cannot separate its explicitly rejected receipt');
});

test('WH03 actual production revision adjustment reverses old receipt before a smaller rereceipt',()=>{
  const data=received();data.releases[0].quantity=8;
  data.movements.push(movement('REVISION','A','W','Q',-10,'adjustment'),movement('NEW-IN','A','W','Q',8));
  assert.equal(metadata(data,'A').blocked,true,'current net8 rejected receipt is still physical authority');
  data.movements.push(movement('VOID-NEW','A','W','Q',-8,'adjustment'));assert.equal(metadata(data,'A').blocked,false,'fully reversed physical receipt has no remaining authority');
});

test('WH03 positive outbound uses established ledger signs for the remaining release contribution',()=>{
  const data=received();data.movements.push(movement('OUT','A','W','Q',3,'out'));
  assert.equal(metadata(data,'A').blocked,true,'remaining7 keeps the current rejected source');
  data.movements.push(movement('OUT-REST','A','W','Q',7,'out'));assert.equal(metadata(data,'A').blocked,false,'the fully consumed contribution has no remaining receipt');
  data.movements.push(movement('RETURN','A','W','Q',3,'return'));assert.equal(metadata(data,'A').blocked,true,'an explicit same-document return restores its physical contribution');
});

test('WH03 injection release and transfer share a number only with explicit handoff and workflow proof',()=>{
  const data=received();data.items.push(item('S','INJ'));data.releases[0]={...release(),source_type:'injection',source_record_id:'WF'};data.movements[0].quantity=8;
  data.transfers=[transfer('T','INJ','W','S',{transfer_no:'Q',quantity:8,qc_status:'not_required'})];
  data.movements.push(movement('SOURCE-IN','S','INJ','WF'),movement('SOURCE-OUT','S','INJ','Q',8,'out'));
  data.workflows=[{id:'WF',form_type:'injection',record_mode:'operational',accepted_count:10,result:''}];
  data.injectionReceipts=[{workflow_record_id:'WF',warehouse_id:'INJ',catalog_item_id:'C',inventory_item_id:'S',quantity:10,created_movement_id:'SOURCE-IN'}];
  data.movements.push(movement('SCRAP','S','INJ','Q',-2,'processing_scrap'));
  data.injectionHandoffs=[{workflow_record_id:'WF',release_id:'Q',transfer_id:'T',source_movement_id:'SOURCE-OUT',scrap_movement_id:'SCRAP',received_quantity:8,scrap_quantity:2}];
  assert.equal(metadata(data,'A').blocked,true);assert.ok(metadata(data,'A').sources.some(source=>source.kind==='release'&&source.id==='Q'));
  for(const [field,value] of [['source_movement_id','MISSING'],['workflow_record_id','OTHER'],['received_quantity',7]]){
    const changed=structuredClone(data);changed.injectionHandoffs[0][field]=value;assert.equal(metadata(changed,'A').blocked,false,field);
  }
});

test('WH03 inspection failure is informational; current exact-row NCR quarantine is explicit',()=>{
  const data=snapshot();data.items=[item('A')];data.inspections=[{id:'I',inventory_item_id:'A',source_release_id:'',result:'fail'}];
  assert.equal(metadata(data,'A').blocked,false);assert.deepEqual(metadata(data,'A').inspectionResults,['fail']);
  assert.match(outboundLotSummary(metadata(data,'A')),/بازرسی ناموفق.*اطلاعاتی/);
  data.ncrs=[{id:'N',inspection_id:'I',source_release_id:'',status:'quarantined',disposition:'quarantine'}];
  assert.equal(metadata(data,'A').blocked,true);
  for(const status of ['closed_released','closed_disposed','awaiting_warehouse','reopened']){data.ncrs[0].status=status;assert.equal(metadata(data,'A').blocked,false,status);}
  data.ncrs[0].status='quarantined';data.ncrs[0].source_release_id='CANCELLED-UNKNOWN';assert.equal(metadata(data,'A').blocked,false,'a missing release must not become a direct-row NCR');
});

test('WH03 release NCR quarantine requires a current proven physical release',()=>{
  const data=received();data.releases[0].qc_status='pending_qc';data.ncrs=[{id:'N',source_release_id:'Q',inspection_id:'',status:'quarantined',disposition:'quarantine'}];
  assert.equal(metadata(data,'A').blocked,true);data.releases[0].status='cancelled';assert.equal(metadata(data,'A').blocked,false);
});

function chain(){const data=received();data.items.push(item('D','D'),item('E','E'));
  data.transfers=[transfer('T1','W','D','A'),transfer('T2','D','E','D')];
  data.movements.push(movement('T1-OUT','A','W','T1',10,'out'),movement('T1-IN','D','D','T1'),movement('T2-OUT','D','D','T2',10,'out'),movement('T2-IN','E','E','T2'));return data;}
test('WH03 exact multi-hop transfer receipts retain upstream explicit rejection through pending transfer QC',()=>{
  const data=chain();const state=buildOutboundLotState(data);assert.equal(state.metadata.get('E').blocked,true);
  assert.ok(state.metadata.get('E').sources.some(s=>s.kind==='release'&&s.id==='Q'));
  assert.deepEqual([...state.related.get('E')].sort(),['A','D','E']);
  assert.equal(state.metadata.get('B').blocked,false);
});

test('WH03 broken dispatch, cancelled or reversed receipt edges stay unresolved',()=>{
  for(const kind of ['wrong-source','wrong-quantity','cancelled','reversed']){
    const data=chain();data.releases[0].qc_status='pending_qc';data.transfers[1].qc_status='pending';
    data.transfers[0].qc_status='rejected';
    if(kind==='wrong-source')data.movements.find(m=>m.id==='T2-OUT').item_id='B';
    if(kind==='wrong-quantity')data.movements.find(m=>m.id==='T2-OUT').quantity=9;
    if(kind==='cancelled')data.transfers[1].status='cancelled';
    if(kind==='reversed')data.movements.push(movement('T2-REV','E','E','T2',-10));
    assert.equal(metadata(data,'E').blocked,false,kind);assert.equal(metadata(data,'E').qcStatus,'unknown',kind);
  }
});

test('WH03 counted partial purchase receipt is physical proof while its transfer remains dispatched',()=>{
  const data=received();data.items.push(item('D','D'));data.transfers=[transfer('T','W','D','A',{status:'dispatched'})];
  data.movements.push(movement('OUT','A','W','T',-10,'out'),movement('COUNT-IN','D','D','T',3));
  data.handoffs=[{transfer_id:'T',dispatch_movement_id:'OUT'}];data.counts=[{id:'COUNT',transfer_id:'T',inventory_item_id:'D',movement_id:'COUNT-IN',quantity:3,quantity_text:'3'}];
  assert.equal(metadata(data,'D').blocked,true);data.counts[0].movement_id='UNRELATED';assert.equal(metadata(data,'D').blocked,false);
});

test('WH03 transfer cycles terminate and FIFO uses valid dates with stable unknown dates last',()=>{
  const data=chain();data.transfers.push(transfer('BACK','E','W','E'));data.movements.push(movement('BACK-OUT','E','E','BACK',10,'out'),movement('BACK-IN','A','W','BACK'));
  assert.equal(metadata(data,'E').blocked,true);assert.ok(metadata(data,'E').issues.includes('cycle'));
  const rows=[{id:'unknown1'},{id:'late',createdAt:'2026-01-02 00:00:00'},{id:'invalid',createdAt:'2026-02-30 00:00:00'},{id:'early',createdAt:'2026-01-01T00:00:00Z'},{id:'unknown2'}];
  assert.deepEqual(sortOutboundLots(rows).map(r=>r.id),['early','late','unknown1','invalid','unknown2']);
  assert.deepEqual(rows.map(r=>r.id),['unknown1','late','invalid','early','unknown2']);
});
