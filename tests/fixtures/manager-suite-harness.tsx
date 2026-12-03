import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import Home from '../../app/page';
import {managerSuiteResponse,managerSuiteScenario,setManagerSuiteScenario} from './manager-suite-data';
import {workbenchPeriod} from '../../app/lib/workbench-data.mjs';
import {managerSuiteRoles as roles,managerSuiteUser} from './manager-suite-actors';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/appearance.css';
import '../../app/form-review.css';
import '../../app/design-system.css';

const initialRole=new URLSearchParams(location.search).get('fixtureActor')||sessionStorage.getItem('manager-suite-actor')||'manager';
const roleKey=Object.hasOwn(roles,initialRole)?initialRole:'manager';
sessionStorage.setItem('manager-suite-actor',roleKey);
let actor=roles[roleKey],offline=false,theme='light',mockWriteRequests=0;
const currentUser=()=>managerSuiteUser(actor);
const purchaseRecord=(index:number,status='pending')=>({id:'P-'+index,requestNo:'DRK-LOCAL-'+index,status,subject:'قطعهٔ نمونهٔ محلی '+index,warehouseId:'W',supplierName:'تأمین‌کنندهٔ نمونه',priority:'normal',items:[{itemName:'قطعهٔ محلی',unit:'عدد',quantity:5}],notes:'',attachmentUrl:'',requestedByUserId:'LOCAL',requestedByName:'ثبت‌کنندهٔ محلی',approvedByName:'',approvedAt:'',purchasedByName:'',purchasedAt:'',receivedByName:'',receivedAt:'',rejectionReason:'',createdAt:'2026-10-02 08:00:00'});
const allPurchases=()=>Array.from({length:26},(_,index)=>purchaseRecord(index,actor===roles.purchase?(index%2?'purchasing':'approved'):actor===roles.receiver?'purchased':'pending'));
const assignedOrder={id:'ORDER-LOCAL',orderCode:'ORD-LOCAL-1',planId:'PLAN',planCode:'PLAN-1',productName:'محصول نمونه',bomRevisionId:'BOM',bomRevisionNo:1,workDate:'1405/07/10',lotNumber:'',targetCount:100,responsibleName:'سرپرست نمونهٔ محلی',status:'released',notes:'',createdAt:'2026-10-02 08:00:00',completedDate:'',completedByName:'',closedAt:''};
const injectionPlan={id:'INJECTION-LOCAL',weekLabel:'هفتهٔ نمونهٔ محلی',planId:'',productName:'محصول نمونه',partName:'قطعهٔ نمونهٔ تزریق',machineCode:'120-1',moldCode:'MOLD',moldName:'قالب نمونه',replacementMoldCode:'',replacementMoldName:'',materialName:'ABS',colorType:'',colorName:'',colorCode:'',startDate:'1405/06/01',endDate:'1405/06/07',targetCount:10,status:'pending_approval',notes:'',announcedByName:'همکار محلی',announcedByUserId:'LOCAL',createdAt:'2026-09-01 08:00:00'};
const ownerDecision={id:'P-0',label:'تصمیم خرید نمونه',detail:'در انتظار تصمیم',href:'/?view=purchase&request=P-0'};
const ownerWork={
  decisions:{count:1,items:[ownerDecision]},
  tasks:{count:1,overdue:1,items:[{id:'SAMPLE-TASK',label:'کار آزمایشی واگذارشده',href:'/?view=tasks&taskId=SAMPLE-TASK'}]},
  mentions:{count:1,items:[{id:'SAMPLE-MENTION',label:'منشن آزمایشی',href:'/?view=chat&conversationId=SAMPLE-CHAT'}]},
  projects:{count:1},
};
const injectionMachines=[{code:'SIM-60',name:'۶۰ تن نمونه'},{code:'SIM-120-1',name:'120-1'},{code:'160-2',name:'۱۶۰-۲ نمونه'}];
const rawFixtureWarehouse={id:'LOCAL-RAW-WH',code:'WH-RAW',name:'انبار مواد اولیه نمونه',warehouseType:'raw',isActive:true};
const ppa2FixtureCatalog={id:'LOCAL-PPA2',code:'EW061',name:'PPA2',category:'مواد اولیه',baseUnit:'کیلوگرم',isActive:true,assignedWarehouseIds:[rawFixtureWarehouse.id]};
const productionRows=[
  {id:'LOCAL-CLEAN-1',formType:'production',workDate:'1405/09/03',productName:'محصول نمونهٔ کلین‌روم',acceptedCount:31,repairedCount:2},
  {id:'LOCAL-CLEAN-2',formType:'production',workDate:'1405/09/10',productName:'محصول نمونهٔ کلین‌روم',acceptedCount:19,repairedCount:0},
  {id:'LOCAL-INJ-1',formType:'injection',workDate:'1405/09/03',machineCode:'120-1',productName:'پوشر نمونه',totalCount:100,acceptedCount:90,scrapCount:10},
  {id:'LOCAL-INJ-2',formType:'injection',workDate:'1405/09/03',machineCode:'160-2',productName:'در کانولای نمونه',totalCount:70,acceptedCount:60,scrapCount:10},
  {id:'LOCAL-INJ-3',formType:'injection',workDate:'1405/09/10',machineCode:'160-2',productName:'بدنهٔ نمونه',totalCount:40,acceptedCount:30,scrapCount:10},
];
const notice=()=>({id:'NOTICE',title:'ابلاغ نمونهٔ محلی',detail:'اعلان خوانده‌شده هم وظیفهٔ باز را نمی‌بندد.',targetView:actor===roles.production?'injection-plan':'purchase',targetRecordId:actor===roles.production?injectionPlan.id:'P-0',isRead:1,createdAt:'2026-10-02 08:00:00'});
const task=(groupId:string,id:string,label:string,targetView:string,status:string,recordType='')=>({groupId,id,label,detail:'اطلاعات نمونه؛ هیچ سند واقعی ساخته نشده است.',status,createdAt:'2026-10-02 08:00:00',dueDate:'',targetView,section:targetView==='injection-plan'?'schedule':targetView==='warehouse'?'injection':'',targetRecordType:recordType});
const makeGroup=(id:string,title:string,view:string,rows:ReturnType<typeof task>[])=>({id,title,view,section:'',recordType:'',total:rows.length,tasks:rows});
function workbench(url:URL) {
  const period=url.searchParams.get('period')||'today';
  const metrics:{id:string;label:string;value:number;unit:string;detail:string;view:string}[]=[],groups:ReturnType<typeof makeGroup>[]=[];
  if(actor.views.includes('module'))metrics.push({id:'module-records',label:'ثبت آمار ماژول',value:period==='today'?12:148,unit:'ثبت',detail:'تعداد ثبت‌ها؛ نه تعداد محصول نهایی',view:'module'},{id:'labor-hours',label:'کارکرد نفرات',value:period==='today'?25.5:304.2,unit:'نفر‌ساعت',detail:'شامل نفر اصلی و کمکی',view:'module'});
  if(actor.views.includes('qc-inspections'))metrics.push({id:'qc-inspections',label:'بازرسی‌های ثبت‌شده',value:period==='today'?5:67,unit:'بازرسی',detail:'سوابق بازهٔ انتخابی',view:'qc-inspections'});
  if(actor.views.includes('finance'))metrics.push({id:'finance-expenses',label:'پرداخت ثبت‌شده',value:12000000,unit:'ریال',detail:'دفتر گردش بازهٔ انتخابی',view:'finance'});
  if([roles.manager,roles.purchase,roles.receiver].includes(actor)) {
    const id=actor===roles.manager?'purchase-approve':actor===roles.purchase?'purchase-buy':'purchase-receive';
    groups.push(makeGroup(id,actor===roles.manager?'خریدهای منتظر تأیید':actor===roles.purchase?'اقدام خرید':'خریدهای منتظر ورود به انبار','purchase',allPurchases().map(row=>task(id,row.id,row.requestNo,'purchase',row.status))));
  }
  if(actor===roles.production){groups.push(makeGroup('production-execute','دستورهای اجرایی من','work-orders',[task('production-execute',assignedOrder.id,assignedOrder.orderCode,'work-orders','released')]));groups.push(makeGroup('injection-approve','تأیید برنامهٔ تزریق','injection-plan',[task('injection-approve',injectionPlan.id,injectionPlan.partName,'injection-plan','pending_approval')]));}
  if(actor===roles.qc)groups.push(makeGroup('quality-review','بچ‌های منتظر کنترل کیفیت','transfer',[task('quality-review','QR-LOCAL','QR-LOCAL-1','transfer','pending_qc','quality-release')]));
  if(actor===roles.warehouse)groups.push(makeGroup('cleanroom-deliver','تحویل قطعات کلین‌روم','cleanroom-requests',[task('cleanroom-deliver','CR-LOCAL','CR-LOCAL-1','cleanroom-requests','requested')]));
  const selected=url.searchParams.get('group'),offset=Number(url.searchParams.get('offset')||0);
  return {userId:actor.id,range:workbenchPeriod(period),groups:groups.map(group=>({...group,tasks:selected?(selected===group.id?group.tasks.slice(offset,offset+20):[]):group.tasks.slice(0,4)})),totalTasks:groups.reduce((sum,group)=>sum+group.total,0),metrics,generatedAt:new Date().toISOString(),page:null};
}
const warehouseReads:string[]=[];
Object.assign(window,{warehouseReads});
window.fetch=async(input,options)=>{
  const url=new URL(typeof input==='string'?input:input instanceof Request?input.url:String(input),location.origin);
  if(url.origin!==location.origin)throw Error('این پیش‌نمایش به سایت اصلی درخواست نمی‌فرستد.');
  const method=options?.method||'GET';if(method!=='GET')mockWriteRequests++;
  if(actor===roles.manager&&managerSuiteScenario==='loading'&&['/api/production-kpis','/api/material-needs','/api/manager-overview','/api/workbench'].includes(url.pathname))return new Promise<Response>((_resolve,reject)=>{options?.signal?.addEventListener('abort',()=>reject(options.signal?.reason),{once:true});});
  const response=(data:unknown,status=200)=>Promise.resolve(new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}}));
  if(url.pathname==='/api/warehouses')warehouseReads.push(url.pathname+url.search);
  const suite=managerSuiteResponse(url,actor.id);if(suite&&(actor===roles.manager||actor===roles.owner))return Promise.resolve(suite);
  if(url.pathname==='/api/milad-dashboard/work')return actor===roles.owner?response(ownerWork):response({error:'دسترسی مجاز نیست.'},403);
  if(actor===roles.owner&&url.pathname==='/api/workflow-records'&&url.searchParams.get('dashboard')==='1'){
    const from=url.searchParams.get('from')||'',to=url.searchParams.get('to')||'';
    return response({records:productionRows.filter(row=>row.workDate>=from&&row.workDate<=to),injectionMachines,nextCursor:null});
  }
  if(actor===roles.owner&&url.pathname==='/api/warehouses'&&url.searchParams.get('warehouseType')==='finished')return response({
    warehouses:[{id:'LOCAL-FINISHED-WH',warehouseType:'finished',isActive:true}],
    items:[{id:'LOCAL-STOCK',warehouseId:'LOCAL-FINISHED-WH',itemName:'کالای نهایی نمونه',catalogItemId:'LOCAL-FINISHED',currentQty:95,unit:'عدد'}],
  });
  if(actor===roles.owner&&url.pathname==='/api/purchase-requests'&&url.searchParams.get('dashboard')==='1')return response({
    count:1,requests:[{id:'P-0',requestNo:'DRK-LOCAL-0',subject:'قطعهٔ نمونهٔ محلی ۰',status:'partially_received',purchased:true,lines:[{id:'P-0-L1',name:'قطعهٔ محلی',unit:'عدد',remaining:'3'}]}],
  });
  if(url.pathname==='/api/auth/me')return response({user:currentUser()});
  if(url.pathname==='/api/appearance')return response({preferences:{theme,backgroundKey:''}});
  if(url.pathname==='/api/workbench')return offline?response({error:'خطای نمونهٔ اتصال'},503):response(workbench(url));
  if(url.pathname==='/api/notifications')return response({notifications:[notice()]});
  if(url.pathname==='/api/production-orders')return response({orders:actor===roles.production?[assignedOrder]:[],executors:[]});
  if(url.pathname==='/api/injection-weekly-plans')return response({plans:actor===roles.production?[injectionPlan]:[],nextCursor:null});
  if(url.pathname==='/api/purchase-requests'){
    if(url.searchParams.has('requestId'))return response({requests:allPurchases().filter(row=>row.id===url.searchParams.get('requestId')),history:[]});
    return response({requests:allPurchases(),history:[],warehouses:[],destinations:[]});
  }
  if(url.pathname==='/api/profile')return response({user:currentUser()});
  if(url.pathname==='/api/master-definitions')return response({definitions:[]});
  if(actor===roles.factoryTehran){
    if(url.pathname==='/api/tehran-payments'&&method==='GET')return response({
      tehranPayments:[{id:'LOCAL-TEHRAN',counterparty:'طرف حساب نمونه',transactionDate:'1405/09/02',description:'پرداخت مستقل نمونه',credit:12345,isOfficialInvoice:1,createdByName:'کاربر نمونه',entrySource:'tehran'}],
      permissions:{canExportTehran:true},
    });
    if(url.pathname==='/api/access-operation'&&url.searchParams.get('scope')==='finance:tehran-payments'&&url.searchParams.get('action')==='export')return response({allowed:true});
    if(url.pathname.startsWith('/api/finance')||url.pathname.startsWith('/api/tehran-payments'))throw Error('Unexpected broader finance request in Tehran-only fixture');
  }
  if(url.pathname==='/api/inventory-adjustments'&&actor===roles.owner)return method==='GET'?response({
    warehouses:[{id:rawFixtureWarehouse.id,name:rawFixtureWarehouse.name,canAdjust:true}],items:[],
    unstockedCatalog:[{catalogItemId:ppa2FixtureCatalog.id,warehouseId:rawFixtureWarehouse.id,code:ppa2FixtureCatalog.code,itemName:ppa2FixtureCatalog.name,unit:ppa2FixtureCatalog.baseUnit,canOpenFirstReceipt:true}],
  }):response({error:'در این آزمون فقط خواندن مجاز است.'},405);
  if(url.pathname==='/api/warehouses'&&actor===roles.owner)return response({warehouses:[rawFixtureWarehouse],items:[],movements:[],catalogItems:[ppa2FixtureCatalog],permissions:{canMove:true,recordWarehouseIds:[rawFixtureWarehouse.id]}});
  if(url.pathname==='/api/warehouses')return response({warehouses:[],items:[],movements:[],catalogItems:[],permissions:{canMove:false,canManage:false,canImport:false,canCreate:false}});
  if(url.pathname==='/api/catalog')return response({products:[],revisions:[],lines:[],items:[],modules:[],parts:[]});
  return response({records:[],plans:[],releases:[],transfers:[],requests:[],history:[],personnel:[],orders:[],executors:[],sources:[],batches:[],dispatches:[],permissions:{recordWarehouseIds:[],approveWarehouseIds:[],canQc:false},nextCursor:null});
};
function ScenarioControls({onChange}:{onChange:()=>void}){return <label style={{display:'flex',alignItems:'center',gap:12,padding:'10px 18px',background:'#fff0e5',color:'#19283e',fontSize:13}}>همهٔ داده‌ها و نام‌ها نمونه‌اند · حالت دریافت<select defaultValue={managerSuiteScenario} onChange={event=>{setManagerSuiteScenario(event.target.value);onChange();}}>{[['normal','عادی'],['partial','دادهٔ ناقص'],['empty','موفق و خالی'],['error','خطای دریافت'],['loading','بارگذاری']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>;}
function Fixture(){
  const [role,setRole]=useState(roleKey),[token,setToken]=useState(0),[dark,setDark]=useState(false),[failed,setFailed]=useState(false);
  return <><ScenarioControls onChange={()=>setToken(value=>value+1)}/><div className="fixture-controls" style={{position:'relative',zIndex:400,background:'#fff',color:'#253d4b',padding:'8px 14px',display:'flex',gap:12,alignItems:'center',flexWrap:'wrap',fontSize:12}}><label>نقش آزمون محلی <select value={role} onChange={event=>{actor=roles[event.target.value];sessionStorage.setItem('manager-suite-actor',event.target.value);setRole(event.target.value);history.replaceState({},'',location.pathname);setToken(value=>value+1);}}>{Object.entries(roles).map(([id,role])=><option key={id} value={id}>{role.roleTitle}</option>)}</select></label><button type="button" onClick={()=>{theme=dark?'light':'dark';setDark(!dark);document.documentElement.dataset.bpaTheme=theme;}}>حالت {dark?'روشن':'تاریک'}</button><button type="button" onClick={()=>{offline=!offline;setFailed(offline);}}>اتصال {failed?'وصل':'قطع'} شود</button><span>نوشتن واقعی صفر · درخواست غیرخواندنی شبیه‌سازی‌شده، شامل ثبت فعالیت: <output data-testid="fixture-writes" data-request-kind="mock-only">{mockWriteRequests}</output></span></div><Home key={role+':'+token}/></>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
