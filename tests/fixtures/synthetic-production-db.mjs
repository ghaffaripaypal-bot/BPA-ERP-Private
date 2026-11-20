export const SYNTHETIC_CATALOG=[['ET014','قطعه چاپ تروکار ۵ آزمون'],['ET015','قطعه چاپ تروکار ۱۲ آزمون'],['ET028','قطعه چاپ تروکار ۵ دوم آزمون'],['ET043','قطعه چاپ تروکار ۱۰ دوم آزمون'],['ET045','قطعه چاپ تروکار ۱۲ دوم آزمون'],['ET050','قطعه چاپ تروکار ۱۰ آزمون'],['ES008','قطعه استپلر کنارگذاشته آزمون'],['ES016','قطعه استپلر خارج از چاپ آزمون'],['ES017','قطعه چاپ استپلر دوم آزمون'],['ES021','قطعه استپلر خارج دوم آزمون'],['ES024','قطعه چاپ استپلر آزمون']];
export const SYNTHETIC_PRODUCTS=[['PRD-HPB-L','HPB-L','هندل کارتریج استپلر سایز لارج','هندل','لارج'],['PRD-PA-BF-18','PA-BF-18','فورسپس سایز 18','فورسپس','18'],['PRD-PA-BF-23','PA-BF-23','فورسپس سایز 23','فورسپس','23'],['PRD-STP-60P','STP-60P','استپلر 60P','استپلر','60P'],['PRD-BPD-05','BPD-05','تروکار 5','تروکار','5'],['PRD-BPD-10','BPD-10','تروکار 10','تروکار','10'],['PRD-BPD-12','BPD-12','تروکار 12','تروکار','12']];
// Fully synthetic, repository-only seed on top of the real migrations. No business data.
export function seedSyntheticProductionDb(sql,{readFileSync,readdirSync,root}){
 for(const file of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
 const q=s=>"'"+String(s).replaceAll("'","''")+"'";
 const roles=[['usr-azizi','test-azizi','آزمون عزیزی','کمک‌سرپرست تولید'],['usr-yazdan','test-yazdan','آزمون یزدان','سرپرست تولید'],['usr-milad-zamani','test-owner','آزمون مالک','ممیز جامع سامانه']];
 for(const [id,username,name,role] of roles)sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES(${q(id)},${q(username)},${q(name)},${q(role)},1)`);
 for(const role of ['کمک‌سرپرست تولید','سرپرست تولید'])for(const view of ['forms','module','production-statistics'])sql.exec(`INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(${q('SYN-'+role+'-'+view)},${q(role)},${q(view)},1,1,1,0)`);
 sql.exec(`INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('SYN-OWNER-ADMIN','ممیز جامع سامانه','admin',1,1,1,1),('SYN-OWNER-SYS','ممیز جامع سامانه','admin:system-owner',1,0,0,0),('SYN-OWNER-FORMS','ممیز جامع سامانه','forms',1,1,1,1),('SYN-OWNER-MODULE','ممیز جامع سامانه','module',1,1,1,1)`);
 for(const [id,code,name,family,variant] of SYNTHETIC_PRODUCTS)sql.exec(`INSERT INTO products(id,code,name,family,variant,is_active) VALUES(${q(id)},${q(code)},${q(name)},${q(family)},${q(variant)},1)`);
 SYNTHETIC_CATALOG.forEach(([code,name])=>sql.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES(${q('SYN-CAT-'+code)},${q(code)},${q(name)},'عدد',1)`));
 sql.exec("INSERT INTO personnel(id,personnel_no,full_name,department,job_title,is_active) VALUES('SYN-PERSON-1','SYN-001','اپراتور آزمون','مونتاژ','بسته‌بندی',1)");
 sql.exec("INSERT OR IGNORE INTO work_shifts(id,code,name,start_time,end_time,is_active) VALUES('SYN-SHIFT-1','1','روز','07:00','17:00',1)");
 sql.exec("INSERT INTO warehouses(id,code,name,warehouse_type,is_active) VALUES('SYN-WH-ASSEMBLY','WH-ASSEMBLY','مونتاژ','assembly',1),('SYN-WH-CLEAN','WH-CLEAN','کلین‌روم','cleanroom',1)");
}
