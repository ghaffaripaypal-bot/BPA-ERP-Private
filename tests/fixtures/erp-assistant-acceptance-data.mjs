export const acceptanceAccounts = {
  owner: { session:'SYN-owner', user:'usr-milad-zamani', person:'ACC-OWNER', code:'ACE-01', name:'مالک نمونه' },
  manager: { session:'SYN-manager', user:'acceptance-manager', person:'ACC-MANAGER', code:'ACE-02', name:'مدیر نمونه' },
  employee: { session:'SYN-other', user:'other', person:'ACC-EMPLOYEE', code:'ACE-03', name:'کارمند نمونه' },
};

const acceptanceRoles = {
  owner:'ممیز جامع سامانه',
  manager:'مدیر آزمایشی دستیار',
  employee:'نقش بدون مجوز برنامه',
};

export function seedAssistantAcceptance({sql}) {
  sql.exec("INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('acceptance-manager','acceptance-manager','مدیر آزمایشی دستیار','مدیر آزمایشی دستیار',1); INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SYN-manager','acceptance-manager','2099-01-01');");
  const person=sql.prepare('INSERT INTO personnel(id,personnel_no,full_name) VALUES(?,?,?)');
  const link=sql.prepare("INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES(?,?,'acceptance')");
  const policy=sql.prepare("INSERT INTO personnel_leave_entitlements(personnel_id,effective_from,opening_minutes,annual_minutes,carry_minutes,revision,updated_by_user_id,updated_by_name) VALUES(?,'1405/08/01',120,480,0,1,?,'آزمایشی')");
  const leave=sql.prepare("INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_category,leave_date,minutes,status,created_by_user_id,created_by_name) VALUES(?,?,?,'hourly','annual','1405/09/15',60,'registered',?,'آزمایشی')");
  for (const {user,person:id,code,name} of Object.values(acceptanceAccounts)) {
    person.run(id,code,name);
    link.run(user,id);
    policy.run(id,user);
    leave.run('A-LEAVE-'+id,id,name,user);
  }
  person.run('AMBIG-01','ACE-04','هم‌نام نمونه');
  person.run('AMBIG-02','ACE-05','هم‌نام نمونه');
  sql.exec("INSERT INTO hr_register_grants(personnel_id,registrar_user_id,can_register_leave,updated_by_user_id) VALUES('ACC-EMPLOYEE','acceptance-manager',1,'usr-milad-zamani')");

  const role=sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view)
    VALUES(?,?,?,1) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1`);
  const output=sql.prepare(`INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed)
    VALUES('role',?,?,?,1) ON CONFLICT(subject_type,subject_id,scope,action) DO UPDATE SET allowed=1`);
  for (const [label,title] of Object.entries(acceptanceRoles)) {
    for (const scope of ['warehouse','warehouse:stock','warehouse:catalog','leave']) {
      role.run('AA-'+label+'-'+scope,title,scope);
    }
    if (label!=='employee') {
      for (const scope of ['plan','plan:monthly','material-needs']) role.run('AA-'+label+'-'+scope,title,scope);
      for (const scope of ['warehouse','warehouse:stock']) output.run(title,scope,'export');
    }
  }
  sql.exec(`
    INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id)
    VALUES('ACC-FIN','WH-ACC-FIN','محصول نهایی','finished','usr-milad-zamani'),
      ('ACC-CLOSED','WH-ACC-CLOSED','پشتیبان آزمون','general','usr-milad-zamani'),
      ('ACC-OPEN','WH-ACC-OPEN','قطعات آزمون','general','usr-milad-zamani'),
      ('ACC-DUP-1','WH-ACC-DUP-1','انبار هم‌نام','general','usr-milad-zamani'),
      ('ACC-DUP-2','WH-ACC-DUP-2','انبار هم‌نام','general','usr-milad-zamani');
    INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view)
    VALUES('ACC-FIN-M','ACC-FIN','acceptance-manager',1),('ACC-OPEN-E','ACC-OPEN','other',1),
      ('ACC-DUP-1-M','ACC-DUP-1','acceptance-manager',1),('ACC-DUP-2-M','ACC-DUP-2','acceptance-manager',1);
    INSERT INTO products(id,code,name) VALUES('ACC-PRODUCT','ACC-SP60','استپلر60P');
    INSERT INTO inventory_catalog(id,code,name,base_unit)
    VALUES('ACC-STAPLER','ACC-SP60','استپلر60P','عدد'),
      ('ACC-DUP-A','ACC-DA','کالای هم‌نام','عدد'),('ACC-DUP-B','ACC-DB','کالای همنام','عدد');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty)
    VALUES('ACC-FIN-A','ACC-FIN','ACC-STAPLER','استپلر60P','عدد','ACC-LOT-A',700),
      ('ACC-FIN-B','ACC-FIN','ACC-STAPLER','استپلر60P','عدد','ACC-LOT-B',420),
      ('ACC-CLOSED-A','ACC-CLOSED','ACC-STAPLER','استپلر60P','عدد','ACC-LOT-C',219),
      ('ACC-OPEN-A','ACC-OPEN','ACC-STAPLER','استپلر60P','عدد','ACC-LOT-D',321),
      ('ACC-ITEM-DA','ACC-FIN','ACC-DUP-A','کالای هم‌نام','عدد','ACC-LOT-E',11),
      ('ACC-ITEM-DB','ACC-FIN','ACC-DUP-B','کالای هم‌نام','عدد','ACC-LOT-F',22);
  `);
}

export const acceptanceProvider = {
  async *respond({question,tools}) {
    if (question.includes('AP-DEMO-09') && tools.some(tool=>tool.name==='monthly_production_shortages')) {
      yield {type:'tool',name:'monthly_production_shortages',args:{planCode:'AP-DEMO-09'}};
      return;
    }
    // An inappropriate report must never satisfy a leave or inventory question.
    yield {type:'tool',name:'no_erp_evidence',args:{}};
  },
};
