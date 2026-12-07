import fs from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

export async function warehouseLedgerFixture() {
 const file=new URL('../release-foundations.test.mjs',import.meta.url),root=new URL('../../',import.meta.url);
 let support=fs.readFileSync(file,'utf8').split('\ntest(')[0];
 support=support.replace("const root = new URL('../', import.meta.url);",`const root = new URL(${JSON.stringify(root.href)});`)
  .replace(/from (["'])(\.\.?\/[^"']+)\1/g,(_m,_q,p)=>'from '+JSON.stringify(new URL(p,file).href))
  .replace("from 'typescript'","from "+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 const mod=await import('data:text/javascript;base64,'+Buffer.from(support+'\nexport {setup,route}; export const database=()=>db; export const beforeWrite=hook=>{beforeBatch=hook;};\n//'+crypto.randomUUID()).toString('base64'));
 mod.setup();const db=mod.database();
 db.exec(`INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('W1','W1','انبار اول','RELEASE-TEST'),('W2','W2','انبار دوم','OTHER');
 INSERT INTO inventory_catalog(id,code,name) VALUES('CA','CA','قطعه مرکزی الف'),('CB','CB','قطعه مرکزی ب');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES
 ('A1','W1','CA','عنوان تاریخی مشترک','عدد','L1',100),('A2','W1','CA','عنوان تاریخی مشترک','عدد','L2',100),
 ('A3','W2','CA','عنوان تاریخی مشترک','عدد','L1',100),('B1','W1','CB','عنوان تاریخی مشترک','عدد','L1',100),('U1','W1','','عنوان تاریخی مشترک','عدد','L1',100);`);
 const insert=db.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name,created_at) VALUES(?,?,?,?,?,'عدد',?,?,?,?,?,'RELEASE-TEST','آزمایش','2026-10-27 00:00:00')`);
 const movement=(id,{type='in',warehouse='W1',item='A1',quantity=1,lot='L1',date='1405/08/01',reference='',notes=''}={})=>insert.run(id,type,warehouse,item,'عنوان تاریخی مشترک',quantity,lot,date,reference,notes);
 for(let i=0;i<126;i++)movement('M'+String(i).padStart(3,'0'),{type:i%2?'out':'in',item:i%2?'A2':'A1',lot:i%2?'L2':'L1',date:i<42?'1405/07/30':i<84?'1405/08/01':'1405/08/02',notes:'گروه اصلی'});
 movement('HIDDEN',{warehouse:'W2',item:'A3',notes:'خصوصی'});movement('SAME-NAME',{item:'B1'});movement('UNKNOWN',{item:'U1'});movement('MISSING',{item:'gone'});
 movement('OTHER',{type:'return',notes:'برگشت'});movement('PREFIX',{type:'out',reference:'HVL-NOT-A-DOCUMENT'});
 const transfer=(id,reference,status='received')=>db.prepare(`INSERT INTO warehouse_transfers(id,transfer_no,status,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,lot_number,requested_by_user_id,requested_by_name,dispatched_at,received_at) VALUES(?,?,?,'W1','W2','A1','عنوان تاریخی مشترک','عدد',7,'L1','RELEASE-TEST','آزمایش','2026-10-27','2026-10-27')`).run(id,reference,status);
 transfer('T1','DOC-EXACT');movement('TRANSFER-OUT',{type:'out',quantity:7,reference:'DOC-EXACT'});movement('TRANSFER-IN',{warehouse:'W2',item:'A3',quantity:7,reference:'DOC-EXACT'});
 transfer('T2','DOC-MISMATCH');movement('WRONG-QTY',{type:'out',quantity:6,reference:'DOC-MISMATCH'});
 transfer('T3','DOC-AMBIGUOUS');movement('AMBIGUOUS-1',{type:'out',quantity:7,reference:'DOC-AMBIGUOUS'});movement('AMBIGUOUS-2',{type:'out',quantity:7,reference:'DOC-AMBIGUOUS'});
 transfer('T4','DOC-REQUESTED','requested');movement('NOT-DISPATCHED',{type:'out',quantity:7,reference:'DOC-REQUESTED'});
 const api=await mod.route('warehouses');
 return {db,movement,transfer,beforeWrite:mod.beforeWrite,state:globalThis.__releaseTest,async raw(query=''){return api.GET(new Request('http://test.invalid/api/warehouses?'+query));},async get(query='') {return api.GET(new Request('http://test.invalid/api/warehouses?action=movement-history&'+query));},async post(payload){return api.POST(new Request('http://test.invalid/api/warehouses',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}));},close(){db.close();}};
}

export function seedWarehouseRefundCardex(f){
 f.db.exec(`INSERT INTO inventory_catalog(id,code,name) VALUES('CT','CT','قطعه آزمون');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES
   ('T1','W1','CT','عنوان تاریخی مشترک','عدد','L1',120),('T2','W1','CT','عنوان تاریخی مشترک','عدد','L1',73);
  INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes)
   VALUES('MOD-T','1405/08/02','آزمون','ماژول','محصول','',150,150,'','',0);`);
 for(const [id,item,type,quantity,date,reference] of [
  ['STOCK-1','T1','in',120,'1405/07/30','STOCK-1'],
  ['STOCK-2','T2','in',80,'1405/07/30','STOCK-2'],
  ['OLD-OUT','T2','out',7,'1405/08/01','OLD-OUT'],
  ['DEBIT-1','T1','production_consume',-120,'1405/08/02','MOD-T'],
  ['DEBIT-2','T2','production_consume',-30,'1405/08/02','MOD-T'],
  ['REFUND-1','T1','production_consume',120,'1405/08/02','MOD-T'],
  ['REFUND-2','T2','production_consume',21,'1405/08/03','MOD-T'],
  ['VOID-REST','T2','production_consume',9,'1405/08/04','MOD-T']
 ])f.movement(id,{item,type,quantity,date,reference});
}
