import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
const root=new URL('../../',import.meta.url);
export function setup({badUnit=false,ambiguousDuplicate=false,itemCode='ET-REAL',bomQuantity='1'}={}){
 const sql=new DatabaseSync(':memory:');
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 const db={prepare(q){let args=[];return{bind(...v){args=v;return this;},async first(){return sql.prepare(q).get(...args)||null;},async all(){return{results:sql.prepare(q).all(...args)};},async run(){const s=sql.prepare(q);return s.reader?{results:s.all(...args),meta:{changes:0}}:{meta:{changes:s.run(...args).changes}};}};},async batch(ss){sql.exec('BEGIN IMMEDIATE');try{for(const s of ss)await s.run();sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}}};
 sql.exec(`INSERT INTO warehouses(id,code,name) VALUES('clean','WH-CLEAN','کلین‌روم'),('assembly','WH-ASSEMBLY','مونتاژ');
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','${itemCode}','قطعه واقعی','عدد');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('S','clean','C','قطعه واقعی','عدد',100);
 INSERT INTO products(id,code,name) VALUES('P','BPD-10','تروکار 10 دوقلو');
 INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('R1','P',1,'archived'),('R2','P',2,'active');
 INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES('L1','R1','قطعه واقعی','${itemCode}','${badUnit?'رول':'عدد'}','${bomQuantity}'),('L2','R2','قطعه واقعی','${itemCode}','عدد','2');
 ${ambiguousDuplicate?`INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES('L3','R1','قطعه واقعی','${itemCode}','عدد','1');`:''}
 INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES
 ('O1','DT1','PLAN','PLAN','تروکار 10 دوقلو','R1',1,'1405/08/01',80,'یزدان','usr-abdoli','عبدلی'),
 ('O2','DT2','PLAN','PLAN','تروکار 10 دوقلو','R1',1,'1405/08/01',50,'یزدان','usr-abdoli','عبدلی');`);
 return{sql,db};
}
