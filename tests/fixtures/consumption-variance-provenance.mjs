export const provenanceOrderIds = {
  independent:'SYN-INDEPENDENT',
  shared:'SYN-SHARED',
  historical:'SYN-HISTORICAL',
  unit:'SYN-UNIT',
  identity:'SYN-IDENTITY',
  converted:'SYN-CONVERTED',
};

const actor='usr-milad-zamani';
const actorName='مدیر آزمایشی';
const itemName='قطعه آزمایشی مصرف';
const countUnit='عدد';

export function seedVarianceProvenance(raw) {
  raw.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES
    ('SYN-variance-only','synthetic-variance','کاربر آزمایشی گزارش','سرپرست تولید',1),
    ('usr-vahedi','synthetic-keeper','انباردار آزمایشی','انبار کلین‌روم',1);
    INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SYN-variance-only','SYN-variance-only','2099-01-01');
    INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES
    ('SYN-OWNER-FACTORY','ممیز جامع سامانه','factory-manager',1,0,0,0),
    ('SYN-OWNER-SYSTEM','ممیز جامع سامانه','admin:system-owner',1,0,0,0),
    ('SYN-OWNER-CLEANROOM','ممیز جامع سامانه','cleanroom-requests',1,0,0,0),
    ('SYN-OWNER-MODULE','ممیز جامع سامانه','module',1,0,0,0),
    ('SYN-OWNER-VARIANCE','ممیز جامع سامانه','consumption-variance',1,0,0,0),
    ('SYN-SUPERVISOR-VARIANCE','سرپرست تولید','consumption-variance',1,0,0,0);
    INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES
      ('SYN-ASSEMBLY','WH-ASSEMBLY','انبار مونتاژ آزمایشی',''),
      ('SYN-CLEANROOM','WH-CLEAN','کلین‌روم آزمایشی','usr-vahedi');
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
      ('SYN-VAR-CAT','SYN-VAR','قطعه آزمایشی مصرف','عدد'),
      ('SYN-VAR-OTHER','SYN-OTHER','قطعه آزمایشی دیگر','عدد'),
      ('SYN-VAR-CONVERTED','EC013','چسب آزمایشی کلیپس','رول');
  `);
  const order=raw.prepare(`INSERT INTO production_orders
    (id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
    VALUES(?,?,'','','نام مشترک',?,?,'1405/08/05',100,?,?,?)`);
  const revision=raw.prepare("INSERT INTO bom_revisions(id,product_id,revision_no) VALUES(?,'SYN-A',?)");
  const bom=raw.prepare(`INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,quantity,unit,catalog_item_id)
    VALUES(?,?,'مونتاژ',?,?,'1',?,?)`);
  const workflow=raw.prepare(`INSERT INTO workflow_records
    (id,form_type,plan_id,plan_code,work_order_code,product_name,bom_revision_id,work_date,total_count,accepted_count,result,cleanroom_request_id,created_by_user_id,created_by_name)
    VALUES(?,'production','','',?,'نام مشترک',?,'1405/08/05',10,10,'passed',?,?,?)`);
  const insertModuleRecord=raw.prepare(`INSERT INTO module_records
    (id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes)
    VALUES(?,'1405/07/28',?,'ماژول نمونه','نام مشترک',?,10,10,'08:00','09:00',60)`);
  const receipt=raw.prepare(`INSERT INTO assembly_module_receipts(id,record_id,revision_no,definition_revision_id,definition_json,receipt_json)
    VALUES(?,?,1,'SYN-DEF','{}',?)`);
  const request=raw.prepare(`INSERT INTO cleanroom_material_requests
    (id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,status,needed_date,requested_by_user_id,requested_by_name)
    VALUES(?,?,?,?,'نام مشترک',?,?,'SYN-CLEANROOM','completed','1405/08/05',?,?)`);
  const requestLine=raw.prepare(`INSERT INTO cleanroom_material_request_lines
    (id,request_id,bom_line_id,section,item_name,item_code,unit,requested_qty,delivered_qty,lot_number,inventory_item_id)
    VALUES(?,?,?,'مونتاژ',?,?,?,120,120,'SYN-LOT',?)`);
  const consumption=raw.prepare(`INSERT INTO assembly_consumptions
    (id,workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,quantity,created_by_user_id,created_by_name)
    VALUES(?,?,?,?,?,?,?,?,?,?)`);
  const stock=raw.prepare(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,lot_number,current_qty,catalog_item_id)
    VALUES(?,'SYN-ASSEMBLY',?,?,'SYN-LOT',200,?)`);
  const movement=raw.prepare(`INSERT INTO inventory_movements
    (id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name)
    VALUES(?,'production_consume','SYN-ASSEMBLY',?,?,?,?,'SYN-LOT','1405/08/05',?,?,?,?)`);
  const proofReceipt=raw.prepare(`INSERT INTO production_consumption_receipts
    (id,record_id,source_type,revision,policy,status,reason,message,actor_id,actor_name)
    VALUES(?,?,'module',1,'if_available','applied','confirmed','سند آزمایشی',?,?)`);
  const proofLine=raw.prepare(`INSERT INTO production_consumption_lines
    (id,receipt_id,item_id,warehouse_id,item_name,unit,quantity,lot_number,catalog_item_id,assembly_consumption_id,movement_id)
    VALUES(?,?,?,'SYN-ASSEMBLY',?,?,?,'SYN-LOT',?,?,?)`);
  const cases={};
  for (const [index,[kind,orderId]] of Object.entries(provenanceOrderIds).entries()) {
    const revNo=index+10;
    const revisionId='REV-'+orderId;
    const displayedItem=kind==='converted'?'چسب آزمایشی کلیپس':itemName;
    const materialCode=kind==='converted'?'EC013':'SYN-VAR';
    const catalog=kind==='converted'?'SYN-VAR-CONVERTED':'SYN-VAR-CAT';
    const requestCatalog=kind==='identity'?'SYN-VAR-OTHER':catalog;
    const base=kind==='converted'?'رول':countUnit;
    const documentUnit=kind==='converted'?countUnit:base;
    const requestUnit=kind==='unit'?'بسته':documentUnit;
    const lineId='LINE-'+orderId;
    const orderCode='WO-'+orderId;
    const workflowId='WF-'+orderId;
    const moduleId='MOD-'+orderId;
    const requestId='R-'+orderId;
    const requestNo='REQ-'+kind.toUpperCase();
    const requestLineId='RL-'+orderId;
    const requestItemId='CRASM-'+requestLineId;
    const receiptItemId=kind==='shared'?requestItemId:'RAW-'+orderId;
    const receiptMovementId='AMMV-'+orderId;
    const takeMovementId=kind==='shared'?receiptMovementId:'MOV-'+orderId;
    const returnMovementId='RETURN-'+orderId;
    const take=kind==='shared'?100:12;
    const receiptQuantity=kind==='converted'?0.01:100;
    revision.run(revisionId,revNo);
    bom.run(lineId,revisionId,displayedItem,materialCode,base,catalog);
    order.run(orderId,orderCode,revisionId,revNo,'آزمایش',actor,actorName);
    request.run(requestId,requestNo,orderId,orderCode,revisionId,revNo,actor,actorName);
    requestLine.run(requestLineId,requestId,lineId,displayedItem,materialCode,requestUnit,requestItemId);
    workflow.run(workflowId,orderCode,revisionId,requestId,actor,actorName);
    insertModuleRecord.run(moduleId,'آزمایش',orderCode);
    stock.run(requestItemId,displayedItem,requestUnit,requestCatalog);
    if(receiptItemId!==requestItemId) stock.run(receiptItemId,displayedItem,base,catalog);
    const allocation={kind:'direct',itemName:displayedItem,unit:base,quantity:receiptQuantity,catalogItemId:catalog,warehouseId:'SYN-ASSEMBLY',itemId:receiptItemId,lot:'SYN-LOT',movementId:receiptMovementId};
    const allocations=[allocation];
    if(kind==='shared') {
      const extraItemId='RAW-'+orderId;
      const extraMovementId='AMMV-EXTRA-'+orderId;
      stock.run(extraItemId,displayedItem,base,catalog);
      movement.run(extraMovementId,extraItemId,displayedItem,base,-7,moduleId,'مصرف مستقیم ماژول',actor,actorName);
      allocations.push({...allocation,quantity:7,itemId:extraItemId,movementId:extraMovementId});
    }
    receipt.run('AR-'+orderId,moduleId,JSON.stringify({status:'applied',allocations}));
    const workflowRef=kind==='shared'?moduleId:workflowId;
    const eventItemName=kind==='historical'?'عنوان داخلی سند قدیمی':displayedItem;
    consumption.run('TAKE-'+orderId,workflowRef,orderId,requestId,requestLineId,eventItemName,requestUnit,take,actor,actorName);
    if(kind!=='shared') consumption.run('RETURN-'+orderId,workflowId,orderId,requestId,requestLineId,eventItemName,requestUnit,-2,actor,actorName);
    movement.run(receiptMovementId,receiptItemId,displayedItem,base,-receiptQuantity,moduleId,'مصرف مستقیم ماژول',actor,actorName);
    if(kind!=='shared'&&kind!=='historical') {
      movement.run(takeMovementId,requestItemId,displayedItem,requestUnit,-take,workflowId,'مصرف مونتاژ از تحویل کلین‌روم',actor,actorName);
      movement.run(returnMovementId,requestItemId,displayedItem,requestUnit,2,workflowId,'اصلاح مصرف سند خروج',actor,actorName);
    }
    if(kind==='shared') {
      // An explicit persisted link fixture. Current normal module registration does
      // not produce an order-linked module receipt and an optional receipt together.
      proofReceipt.run('PC-'+orderId,moduleId,actor,actorName);
      proofLine.run('PCL-'+orderId,'PC-'+orderId,receiptItemId,displayedItem,base,receiptQuantity,catalog,'TAKE-'+orderId,receiptMovementId);
    }
    cases[kind]={orderId,lineId,requestNo,moduleId,requestId,requestLineId,requestItemId,requestUnit,workflowId,takeMovementId,receiptMovementId};
  }
  return cases;
}
