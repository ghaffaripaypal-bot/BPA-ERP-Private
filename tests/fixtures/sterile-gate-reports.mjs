import {warehouseLedgerFixture} from './warehouse-ledger98-api.mjs';
import {ensureBomRuntimeColumns} from '../helpers/bom-runtime-columns.mjs';
import {readFlowSnapshot} from '../../app/lib/flow-report-data.mjs';
import {buildFlowReport} from '../../app/lib/flow-report.mjs';

export async function sterileGateReports(){
 const f=await warehouseLedgerFixture();
 ensureBomRuntimeColumns(f.db);
 const scope={product:'محصول آزمون',from:'1405/08/02',to:'1405/08/02'};
 const link={lineId:'LT',dispatchId:'ST',dispatchNo:'ST-20',dispatchDate:scope.from,dispatchTime:'09:15',movementId:'OUT-20'};
 f.state.user.permissions=['exit-permits','exit-permits:management','warehouse','warehouse:history','reports','reports:flow'].map(viewId=>({viewId,canView:1}));
 f.db.exec(`
 INSERT INTO inventory_catalog(id,code,name) VALUES('CP','CP','محصول آزمون');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty)
 VALUES('P1','W1','CP','محصول آزمون','عدد','LOT-1',80);
 INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name,created_at)
 VALUES ('IN-100','in','W1','P1','محصول آزمون','عدد',100,'LOT-1','1405/08/01','IN-100','w','انبار','2026-10-23 04:00:00'),
 ('OUT-20','out','W1','P1','محصول آزمون','عدد',20,'LOT-1','1405/08/02','ST-20','w','انبار','2026-10-24 06:00:00');
 INSERT INTO sterile_dispatches(id,dispatch_no,warehouse_id,inventory_item_id,item_name,unit,quantity,lot_number,dispatch_date,dispatch_time,destination_name,recipient_name,created_by_user_id,created_by_name,status)
 VALUES('ST','ST-20','W1','P1','محصول آزمون','عدد',20,'LOT-1','1405/08/02','09:15','مقصد خصوصی','گیرنده','w','انبار','dispatched_closed');
 INSERT INTO exit_permits(id,permit_no,exit_type_id,exit_type_code,exit_type_name,reason,recipient_name,planned_exit_date,status,requester_user_id,requester_name,gate_actor_id,gate_actor_name,actual_exit_date,actual_exit_at)
 VALUES('EP','EP-20','PRODUCT','PRODUCT','محصول','آزمون','گیرنده','1405/08/02','exited','u','درخواست','g','نگهبان آزمون','1405/09/01','1405/09/01 11:47');
 INSERT INTO exit_permit_items(id,permit_id,line_no,warehouse_id,warehouse_name,inventory_item_id,catalog_item_id,item_name,unit,lot_number,requested_qty,approved_qty,out_movement_id)
 VALUES('LT','EP',1,'W1','انبار اول','P1','CP','محصول آزمون','عدد','LOT-1',20,20,'OUT-20');
 `);
 const history=(id,data)=>f.db.prepare("INSERT INTO exit_permit_history(id,permit_id,stage,action,actor_user_id,actor_name,details_json) VALUES(?,'EP','gate','gate_exit','g','نگهبان آزمون',?)").run(id,data);
 const actualExitAt='1405/09/01 11:47';
 history('H',JSON.stringify({sterileLinks:[link],actualExitAt}));
 f.db.prepare("INSERT INTO sterile_dispatch_events(id,dispatch_id,event_type,details_json,created_by_user_id,created_by_name) VALUES('E','ST','gate_exit',?,'g','نگهبان آزمون')").run(JSON.stringify({
  permitId:'EP',permitNo:'EP-20',lineId:link.lineId,movementId:link.movementId,actualExitAt
 }));
 return {...f,history,link,
  async cardex(){const response=await f.raw('catalogItemId=CP&warehouseId=W1');if(!response.ok)throw Error(await response.text());return (await response.json()).cardex;},
  async flow(day=scope.from){const filters={...scope,from:day,to:day};return buildFlowReport(await readFlowSnapshot(f.state.adapter,filters,f.state.user),filters);}
 };
}
