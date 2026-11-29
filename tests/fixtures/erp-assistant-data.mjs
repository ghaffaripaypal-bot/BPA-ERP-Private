import { shortageFixture } from './production-plan-shortages-api.mjs';

export const assistantDemoActors = {
  planner: 'SYN-planner',
  limited: 'SYN-other',
  stock: 'SYN-other',
  expired: 'SYN-preview-expired',
};

export const finishedGoodsAssistantRole = 'نقش بدون مجوز برنامه';

export function seedAssistantFinishedGoods(fixture) {
  const grant = fixture.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view)
    VALUES(?,?,?,1) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1`);
  const outputGrant = fixture.sql.prepare(`INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed)
    VALUES('role',?,?,?,1)`);
  for (const view of ['warehouse','warehouse:stock','lot-traceability']) {
    grant.run('ASSISTANT-TEST-'+view,finishedGoodsAssistantRole,view);
    for (const action of ['export','print']) outputGrant.run(finishedGoodsAssistantRole,view,action);
  }
  fixture.sql.exec(`INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('FIN','WH-FP','انبار نمونه','finished');
    INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view) VALUES('FIN-OTHER','FIN','other',1);
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('FIN-CATALOG','BPD-10','تروکار 10 دوقلو','عدد');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty)
    VALUES('FIN-ITEM','FIN','FIN-CATALOG','تروکار 10 دوقلو','عدد','LOT-SYNTHETIC-FILE',9);`);
}

export function seedAssistantGlobalRead(fixture) {
  seedAssistantFinishedGoods(fixture);
  const grant = fixture.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view)
    VALUES(?,?,?,1) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1`);
  for (const view of ['bom', 'warehouse:catalog']) grant.run('ASSISTANT-GLOBAL-PREVIEW-'+view, finishedGoodsAssistantRole, view);
  fixture.sql.exec(`
    UPDATE products SET name='تروکار ۱۰ دوقلو' WHERE id='P';
    UPDATE warehouses SET name='انبار محصول نهایی نمونه' WHERE id='FIN';
    INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('PACK-PREVIEW','WH-PACK','انبار بسته‌بندی نمونه','packaging');
    INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view) VALUES('PACK-PREVIEW-OTHER','PACK-PREVIEW','other',1);
    INSERT INTO products(id,code,name,family,variant)
    VALUES('FORCEPS-ERP-DEMO','PA-BF-23','فورسپس سایز ۲۳','فورسپس','۲۳');
    INSERT INTO inventory_catalog(id,code,name,base_unit)
    VALUES('CAT-FD96CD1D-2','PA-BF-23','فورسپس سایز ۲۳','عدد');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty)
    VALUES('FORCEPS-FIN-DEMO','FIN','CAT-FD96CD1D-2','فورسپس سایز ۲۳','عدد','LOT-FIN-DEMO',10),
      ('FORCEPS-PACK-DEMO','PACK-PREVIEW','CAT-FD96CD1D-2','فورسپس سایز ۲۳','عدد','LOT-PACK-DEMO',16);
  `);
}

export function erpAssistantFixture(assistantEnvironment) {
  const fixture = shortageFixture({ itemCode: 'ET014', assistantEnvironment });
  fixture.sql.exec(`
    UPDATE inventory_catalog SET name='قطعهٔ نمونه' WHERE id='C';
    UPDATE inventory_items SET item_name='قطعهٔ نمونه',current_qty=5 WHERE id='S';
    UPDATE production_plans SET plan_code='AP-DEMO-09-R1',plan_batch_code='AP-DEMO-09',
      plan_month='آذر ۱۴۰۵',product_name='تروکار ۱۰ دوقلو (آزمایشی)',
      target_count=100,bom_revision_id='',bom_revision_no=0 WHERE id='PLAN';
    INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
      VALUES('DEMO-INJ-ROOT','مسئول برنامه‌ریزی','injection-plan',1,1,0,0),
        ('DEMO-INJ-STAGE','مسئول برنامه‌ریزی','injection-plan:shortage',1,0,0,0)
      ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=excluded.can_view,can_record=excluded.can_record;
    INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
      VALUES('usr-abdoli','purchase',0,0,0,0,'usr-milad-zamani'),('other','purchase',0,0,0,0,'usr-milad-zamani');
    INSERT INTO app_sessions(id,user_id,expires_at)
      VALUES('SYN-preview-expired','usr-abdoli',datetime('now','-1 minute'));
  `);
  return fixture;
}
