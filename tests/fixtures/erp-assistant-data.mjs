import { shortageFixture } from './production-plan-shortages-api.mjs';

export const assistantDemoActors = {
  planner: 'SYN-planner',
  limited: 'SYN-other',
  expired: 'SYN-preview-expired',
};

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
