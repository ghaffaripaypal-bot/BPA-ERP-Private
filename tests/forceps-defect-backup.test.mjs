import test from 'node:test';import assert from 'node:assert/strict';
import {prepareForcepsDefectBackup} from '../app/lib/forceps-defect-backup.mjs';
const group=['record_operation_details','module_records','inventory_items','inventory_movements'];
const bad=message=>{throw Error(message);};
const db={prepare(sql){return{async first(){return sql.includes('sqlite_master')?{present:1}:null;},async all(){return{results:[{details_json:JSON.stringify({forcepsDefect:{count:2}})}]};}};}};
function snapshot(){const receipt={count:2,itemId:'I',warehouseId:'W',catalogId:'C',productCode:'PA-BF-18',lot:'L',movementId:'M'};return{tables:group,data:{record_operation_details:[{record_id:'R',record_type:'module',details_json:JSON.stringify({forcepsDefect:receipt})}],module_records:[{id:'R',module_name:'کنترل کیفیت',total_count:10,healthy_count:8,repair_pending_count:0}],inventory_items:[{id:'I',warehouse_id:'W',catalog_item_id:'C',item_name:'فورسپس',unit:'عدد',lot_number:'L',current_qty:10}],inventory_movements:[{id:'M',reference_no:'R',movement_type:'production_consume',item_id:'I',warehouse_id:'W',unit:'عدد',lot_number:'L',quantity:-2}]}};}
const check=(target,current=snapshot(),allowed=group)=>prepareForcepsDefectBackup(db,target,current,allowed,bad);
test('full matching receipt and legacy records without receipt are allowed',async()=>{const current=snapshot();current.data.module_records.push({id:'LEGACY'});await check(structuredClone(current),current);});
test('partial restore with existing defect receipt is refused',async()=>{await assert.rejects(check(snapshot(),snapshot(),['inventory_items']),/باید.*هم/);});
for(const [name,mutate] of Object.entries({
 'delete receipt':d=>d.record_operation_details.pop(),
 'delete record':d=>d.module_records.pop(),
 'change count':d=>d.module_records[0].healthy_count=9,
 'remove stock':d=>d.inventory_items.pop(),
 'change lot':d=>d.inventory_items[0].lot_number='other',
 'remove movement':d=>d.inventory_movements.pop(),
 'change movement':d=>d.inventory_movements[0].quantity=-1,
 'unexplained balance change':d=>d.inventory_items[0].current_qty=11,
})){test('refuses '+name,async()=>{const s=snapshot();mutate(s.data);await assert.rejects(check(s));});}
test('new unrelated ledger movement can explain later balance',async()=>{const s=snapshot();s.data.inventory_movements.push({...s.data.inventory_movements[0],id:'EXTRA',reference_no:'else',movement_type:'in',quantity:3});s.data.inventory_items[0].current_qty=13;await check(s);});
