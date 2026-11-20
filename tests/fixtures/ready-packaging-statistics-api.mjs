import {statisticsUiApi} from './azizi-statistics-api.mjs';

let sequence=0;
export async function readyStatisticsFixture(){
 const previous=process.env.BPA_AZIZI_UI_FOCUS;
 process.env.BPA_AZIZI_UI_FOCUS='ready-cba-'+process.pid+'-'+(++sequence);
 let f;try{f=await statisticsUiApi({synthetic:true});}finally{if(previous===undefined)delete process.env.BPA_AZIZI_UI_FOCUS;else process.env.BPA_AZIZI_UI_FOCUS=previous;}
 const products=f.sql.prepare('SELECT id,code,name,family,variant,is_active AS isActive FROM products').all();
 const handle=products.find(p=>p.code==='HPB-L');
 const readyProducts=['HPB-L','PA-BF-18','PA-BF-23'].map(code=>products.find(p=>p.code===code));
 const personnel=f.sql.prepare('SELECT id,personnel_no AS personnelNo,full_name AS fullName,department,job_title AS jobTitle,is_active AS isActive FROM personnel WHERE is_active=1').all();
 const shifts=f.sql.prepare('SELECT id,code,name,start_time AS startTime,end_time AS endTime,is_active AS isActive FROM work_shifts WHERE is_active=1').all();
 const context={currentUser:f.state.user,products,revisions:f.sql.prepare('SELECT id,product_id AS productId,revision_no AS revisionNo,status FROM bom_revisions').all(),bomLines:f.sql.prepare('SELECT id,bom_revision_id AS bomRevisionId,section,item_name AS itemName,item_code AS itemCode,catalog_item_id AS catalogItemId,quantity,unit FROM bom_lines').all()};
 const operator=personnel.find(p=>/مونتاژ|بسته.?بندی/.test(p.department+' '+p.jobTitle));
 const payload=(patch={})=>({recordMode:'statistics_only',inventoryPolicy:'if_available',activityType:'production',productName:handle.name,moduleName:'بسته‌بندی',operatorPersonnelId:operator.id,operatorName:operator.fullName,workDate:'1405/08/04',shift:shifts[0].code,totalCount:3,healthyCount:3,repairedCount:0,repairPendingCount:0,washingCount:0,returnedCount:0,downtimeMinutes:0,startTime:'08:00',endTime:'09:00',wasteRows:[],previousModuleReturnDetails:[],helpers:[],workOrder:'',...patch});
 const dispatch=(url,method='GET',body,headers={})=>{const requestHeaders=new Headers(headers);if(method==='POST'&&!requestHeaders.has('Idempotency-Key'))requestHeaders.set('Idempotency-Key',crypto.randomUUID());return f.dispatch(url,method,body,Object.fromEntries(requestHeaders));};
 const useActor=async id=>{const actor=f.sql.prepare('SELECT id,display_name AS displayName,role_title AS roleTitle FROM factory_users WHERE id=? AND is_active=1').get(id);if(!actor)throw Error('Existing active actor required');actor.permissions=await f.state.auth.permissionsForUser(actor);actor.accessResolved=true;f.state.user=actor;context.currentUser=actor;return actor;};
 // usr-azizi is operational-only for new module records; independent statistics are recorded by usr-yazdan.
 await (async id=>{const actor=f.sql.prepare('SELECT id,display_name AS displayName,role_title AS roleTitle FROM factory_users WHERE id=? AND is_active=1').get(id);actor.permissions=await f.state.auth.permissionsForUser(actor);actor.accessResolved=true;f.state.user=actor;context.currentUser=actor;})('usr-yazdan');
 return {...f,dispatch,products,handle,readyProducts,personnel,shifts,context,payload,useActor};
}
