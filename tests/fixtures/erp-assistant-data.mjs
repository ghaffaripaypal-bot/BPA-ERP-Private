import { shortageFixture } from './production-plan-shortages-api.mjs';

export const assistantDemoActors = {
  planner: 'SYN-planner',
  limited: 'SYN-other',
  stock: 'SYN-other',
  expired: 'SYN-preview-expired',
  owner: 'SYN-owner',
  blocked: 'SYN-blocked',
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
    INSERT INTO factory_users(id,username,display_name,role_title,is_active)
      VALUES('usr-blocked','synthetic-blocked','کاربر بسته‌شده','نقش بدون مجوز برنامه',1);
    INSERT INTO app_sessions(id,user_id,expires_at)
      VALUES('SYN-preview-expired','usr-abdoli',datetime('now','-1 minute')),
        ('SYN-blocked','usr-blocked','2099-01-01');
    INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
      VALUES('DEMO-INJ-ROOT-OWNER','ممیز جامع سامانه','injection-plan',1,1,0,0),
        ('DEMO-INJ-STAGE-OWNER','ممیز جامع سامانه','injection-plan:shortage',1,0,0,0)
      ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=excluded.can_view,can_record=excluded.can_record;
  `);
  return fixture;
}

export function seedAssistantStageStock(fixture) {
  // Synthetic balances deliberately differ from live values; the same approved count and route identities are exercised.
  fixture.sql.exec(`
    INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES('STAGE-MODULE-ACCESS','نقش بدون مجوز برنامه','module',1);
    INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('STAGE-WH','WH-ASSEMBLY-TEST','انبار مونتاژ نمونه','assembly'),('HIDDEN-STAGE','WH-HIDDEN-STAGE','انبار محدود','general');
    INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view) VALUES('STAGE-ACCESS','STAGE-WH','other',1);
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('STAGE-C','ITM-TEST-STAGE','پیش تولید در کانولا','عدد'),('RAW-C','ET029','درب کانولا ۱۰–۱۲','عدد');
    INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('TEST-STAGE-V','fixture-stage','2000-01-01','fixture','other','fixture');
    INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
      ('TEST-STAGE-V','route-stage','trocar','پیش تولید در کانولا','module','','','عدد',''),
      ('TEST-STAGE-V','route-10','trocar','پرس کانولا سایز 10','module','','','عدد',''),
      ('TEST-STAGE-V','route-12','trocar','پرس کانولا سایز 12','module','','','عدد',''),
      ('TEST-STAGE-V','count-baseline:sample','trocar','پیش تولید در کانولا','module','STAGE-C','ITM-TEST-STAGE','عدد','approved_count_baseline'),
      ('TEST-STAGE-V','raw-10','trocar','در کانولا سایز 10/12','raw','RAW-C','ET029','عدد','');
    INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
      ('TEST-STAGE-V','route-10','route-stage',1,1),('TEST-STAGE-V','route-12','route-stage',1,2),('TEST-STAGE-V','route-stage','raw-10',1,3);
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,item_category,current_qty) VALUES
      ('stage-zero','STAGE-WH','STAGE-C','پیش تولید در کانولا','عدد','assembly',0),
      ('stage-count','STAGE-WH','STAGE-C','درب کانولا فنرخورده','عدد','assembly_count_baseline',17),
      ('raw-count','STAGE-WH','RAW-C','درب کانولا سایز 10/12','عدد','raw',999),
      ('hidden-count','HIDDEN-STAGE','STAGE-C','پیش تولید در کانولا','عدد','assembly',101);
    INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES
      ('stage-zero','TEST-STAGE-V','route-stage'),('stage-count','TEST-STAGE-V','count-baseline:sample'),
      ('hidden-count','TEST-STAGE-V','route-stage'),('raw-count','TEST-STAGE-V','raw-10');
  `);
}
