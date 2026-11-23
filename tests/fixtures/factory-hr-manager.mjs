export function factoryManager(db) {
 const id='usr-c25f4657-3', person='PER-75fb7cb1-b', role='مدیر منتخب آزمون';
 db.prepare('INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES(?,?,?,?,1)').run(id,'designated-manager','حساب مصنوعی',role);
 db.prepare('INSERT INTO personnel(id,personnel_no,full_name,is_active) VALUES(?,?,?,1)').run(person,'9201','پرونده مصنوعی');
 db.prepare("INSERT OR IGNORE INTO hr_positions(id,title,is_final_approver,is_active) VALUES('POS-FACTORY-MANAGER','مدیر کارخانه',1,1)").run();
 db.prepare("INSERT INTO hr_position_assignments(id,position_id,personnel_id) VALUES('test-manager','POS-FACTORY-MANAGER',?)").run(person);
 db.prepare("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_approve) VALUES('test-manager-leave',?,'leave',1,1)").run(role);
 return {id,displayName:'مدیر مصنوعی',roleTitle:role,permissions:[
   {viewId:'leave',canView:1,canApprove:1,canRecord:1},{viewId:'leave:manage-all',canView:1}]};
}
