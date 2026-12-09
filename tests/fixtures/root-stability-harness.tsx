import{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {workbenchPeriod} from '../../app/lib/workbench-data.mjs';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/appearance.css';
import '../../app/form-review.css';
import '../../app/design-system.css';
import Home from '../../app/page';

const roles:Record<string,{id:string;displayName:string;roleTitle:string;views:string[]}>= {
  goodsReviewer:{id:'usr-c25f4657-3',displayName:'مدیر کارخانه نمونه',roleTitle:'مدیر کارخانه',views:[]},
  keeper:{id:'usr-ghavamzadeh',displayName:'انباردار نمونهٔ محلی',roleTitle:'انباردار کل',views:['purchase']},
  manager:{id:'usr-milad-zamani',displayName:'مدیر نمونهٔ محلی',roleTitle:'ممیز جامع سامانه',views:['purchase','module','performance','qc-inspections','finance','reports','progress','monthly-closing','chat']},
  production:{id:'usr-yazdan',displayName:'سرپرست نمونهٔ محلی',roleTitle:'سرپرست تولید',views:['module','work-orders','forms','performance','injection-plan','cleanroom-requests','chat']},
  qc:{id:'LOCAL-QC',displayName:'QC نمونهٔ محلی',roleTitle:'سرپرست QC',views:['qc-inspections','transfer','nonconformities','chat']},
  warehouse:{id:'LOCAL-WH',displayName:'انبار نمونهٔ محلی',roleTitle:'مسئول انبار کلین‌روم',views:['warehouse','transfer','cleanroom-requests','chat']},
  purchase:{id:'usr-saghian',displayName:'خرید نمونهٔ محلی',roleTitle:'مسئول خرید',views:['purchase','chat']},
  receiver:{id:'usr-ghavamzadeh',displayName:'دریافت نمونهٔ محلی',roleTitle:'مسئول انبار',views:['purchase','warehouse','chat']},
  finance:{id:'LOCAL-FINANCE',displayName:'مالی نمونهٔ محلی',roleTitle:'مسئول مالی و پرسنل',views:['finance','payroll','chat']},
};
const requestedRole=new URLSearchParams(location.search).get('role');
const initialRole=requestedRole==='keeper'||requestedRole==='goodsReviewer'?requestedRole:'manager';
let goodsDecision='pending',goodsReason='';
let actor=roles[initialRole],offline=false,theme='light',writeRequests=0;
const rolePermissions=()=>[...actor.views,'dashboard','profile'].map(viewId=>({roleTitle:actor.roleTitle,viewId,canView:1,canRecord:1,canEdit:1,canApprove:1}));
const currentUser=()=>({...actor,username:'local.fixture',email:'',mobile:'',avatarKey:'',mustChangePin:0,permissions:rolePermissions()});
const purchaseRecord=(index:number,status='pending')=>({id:'P-'+index,requestNo:'DRK-LOCAL-'+index,status,subject:'قطعهٔ نمونهٔ محلی '+index,warehouseId:'W',supplierName:'تأمین‌کنندهٔ نمونه',priority:'normal',items:[{itemName:'قطعهٔ محلی',unit:'عدد',quantity:5}],notes:'',attachmentUrl:'',requestedByUserId:'LOCAL',requestedByName:'ثبت‌کنندهٔ محلی',approvedByName:'',approvedAt:'',purchasedByName:'',purchasedAt:'',receivedByName:'',receivedAt:'',rejectionReason:'',createdAt:'2026-10-02 08:00:00'});
const allPurchases=()=>Array.from({length:26},(_,index)=>purchaseRecord(index,actor===roles.purchase?(index%2?'purchasing':'approved'):actor===roles.receiver?'purchased':'pending'));
const assignedOrder={id:'ORDER-LOCAL',orderCode:'ORD-LOCAL-1',planId:'PLAN',planCode:'PLAN-1',productName:'محصول نمونه',bomRevisionId:'BOM',bomRevisionNo:1,workDate:'1405/07/10',lotNumber:'',targetCount:100,responsibleName:'سرپرست نمونهٔ محلی',status:'released',notes:'',createdAt:'2026-10-02 08:00:00',completedDate:'',completedByName:'',closedAt:''};
const injectionPlan={id:'INJECTION-LOCAL',weekLabel:'هفتهٔ نمونهٔ محلی',planId:'',productName:'محصول نمونه',partName:'قطعهٔ نمونهٔ تزریق',machineCode:'120-1',moldCode:'MOLD',moldName:'قالب نمونه',replacementMoldCode:'',replacementMoldName:'',materialName:'ABS',colorType:'',colorName:'',colorCode:'',startDate:'1405/06/01',endDate:'1405/06/07',targetCount:10,status:'pending_approval',notes:'',announcedByName:'همکار محلی',announcedByUserId:'LOCAL',createdAt:'2026-09-01 08:00:00'};
const notice=()=>actor===roles.goodsReviewer?{id:'GOODS-NOTICE',title:'نتیجه درخواست کالای نمونه',detail:'شرح نتیجه',targetView:'goods-requests',targetRecordId:'GR-OLDER',isRead:1,createdAt:'2026-10-02 08:00:00'}:({id:'NOTICE',title:'ابلاغ نمونهٔ محلی',detail:'اعلان خوانده‌شده هم وظیفهٔ باز را نمی‌بندد.',targetView:actor===roles.production?'injection-plan':'purchase',targetRecordId:actor===roles.production?injectionPlan.id:'P-0',isRead:1,createdAt:'2026-10-02 08:00:00'});
const task=(groupId:string,id:string,label:string,targetView:string,status:string,recordType='')=>({groupId,id,label,detail:'اطلاعات نمونه؛ هیچ سند واقعی ساخته نشده است.',status,createdAt:'2026-10-02 08:00:00',dueDate:'',targetView,section:targetView==='injection-plan'?'schedule':targetView==='warehouse'?'injection':'',targetRecordType:recordType});
const makeGroup=(id:string,title:string,view:string,rows:any[])=>({id,title,view,section:'',recordType:'',total:rows.length,tasks:rows});
function workbench(url:URL) {
  const period=url.searchParams.get('period')||'today';
  const metrics:any[]=[],groups:any[]=[];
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
window.fetch=async(input,options)=>{
  const url=new URL(typeof input==='string'?input:input instanceof Request?input.url:String(input),location.origin);
  if(url.origin!==location.origin)throw Error('این پیش‌نمایش به سایت اصلی درخواست نمی‌فرستد.');
  const method=options?.method||'GET';if(method!=='GET')writeRequests++;
  const response=(data:any,status=200)=>Promise.resolve(new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}}));
  if(url.pathname==='/api/auth/me')return response({user:currentUser()});
  if(url.pathname==='/api/appearance')return response({preferences:{theme,backgroundKey:''}});
  if(url.pathname==='/api/push')return response({preferences:{action:true,purchase:true,ncr:true,approval:true},devices:[],configured:false,publicKey:''});
  if(url.pathname==='/api/erp-assistant'||url.pathname==='/api/erp-assistant/settings'){
    document.body.dataset.assistantReads=String(Number(document.body.dataset.assistantReads||0)+1);
    const open=actor.id==='usr-milad-zamani';
    if(!open)return response({available:false,history:false,providers:[]}, url.pathname.endsWith('/settings')?403:200);
    return response({available:true,history:true,provider:'deepseek',providers:[]});
  }
  if(url.pathname==='/api/workbench')return offline?response({error:'خطای نمونهٔ اتصال'},503):response(workbench(url));
  if(url.pathname==='/api/notifications')return response({notifications:[notice()]});
  if(url.pathname==='/api/production-orders')return response({orders:actor===roles.production?[assignedOrder]:[],executors:[]});
  if(url.pathname==='/api/injection-weekly-plans')return response({plans:actor===roles.production?[injectionPlan]:[],nextCursor:null});
  if(url.pathname==='/api/purchase-requests'){
    document.body.dataset.purchaseReads=String(Number(document.body.dataset.purchaseReads||0)+1);
    await new Promise(resolve=>setTimeout(resolve,250));
    if(url.searchParams.has('requestId'))return response({requests:allPurchases().filter(row=>row.id===url.searchParams.get('requestId')),history:[]});
    return response({requests:allPurchases(),history:[],warehouses:[],destinations:[]});
  }
  if(url.pathname==='/api/purchase-catalog'){
    const item={id:'C',code:'LOCAL-C',name:'قطعه نمونه کارتابل',baseUnit:'عدد'};
    return response({items:item.name.includes(url.searchParams.get('q')||'')?[item]:[],nextCursor:null});
  }
  if(url.pathname==='/api/goods-requests'){
    const reviewer=actor===roles.goodsReviewer;
    if(method==='POST'&&reviewer){
     const body=JSON.parse(String(options?.body||'{}'));
     if(goodsDecision!=='pending'||!['approve','reject'].includes(body.action))return response({error:'تصمیم نامعتبر'},409);
     goodsDecision=body.action==='approve'?'approved':'rejected';goodsReason=body.reason||'';
     return response({id:'GR-LOCAL'});
    }
    if(method==='POST'){
     document.body.dataset.goodsPost=String(options?.body||'');
     return response({id:'GR-NEW'},201);
    }
    const row={approvalStatus:reviewer?goodsDecision:'legacy',decidedName:reviewer&&goodsDecision!=='pending'?actor.displayName:'',decisionReason:goodsReason,id:'GR-LOCAL',itemName:'قطعه نمونه کارتابل',unit:'عدد',quantity:10,delivered:reviewer?0:6,revision:1,requesterName:'درخواست‌کنندهٔ نمونه',catalogItemId:'C',notes:'برای آماده‌سازی سفارش نمونه'};
    if(url.searchParams.get('id')==='GR-OLDER'&&reviewer)return response({row:{...row,id:'GR-OLDER',itemName:'کالای خارج از صفحهٔ اول',notes:'شرح درخواست آرشیوی'},purchases:[],deliveries:[]});
    return response(url.searchParams.has('id')?{row,purchases:[],deliveries:[]}:{rows:[row],hasMore:false,keeper:actor===roles.keeper,reviewer,units:['عدد','گرم','کیلوگرم','لیتر','متر','رول','بسته']});
  }
  if(url.pathname==='/api/warehouses'&&url.searchParams.get('section')==='out'){
    return response({warehouses:[{id:'W',code:'WH-CONS',name:'انبار نمونه',isActive:1}],items:[{
      id:'I-GOODS',warehouseId:'W',catalogItemId:'C',itemName:'قطعه نمونه کارتابل',unit:'عدد',lotNumber:'LOT-LOCAL',currentQty:8,
      outboundAvailability:{status:'known',maxOutboundQty:2,pooledAvailableQty:2,pooledReservedQty:6}
    }],permissions:{recordWarehouseIds:['W'],packingMovementWarehouseIds:[],assemblyMovementWarehouseIds:[]}});
  }
  if(url.pathname==='/api/profile')return response({user:currentUser()});
  if(url.pathname==='/api/master-definitions')return response({definitions:[]});
  if(url.pathname==='/api/warehouses')return response({warehouses:[],items:[],movements:[],catalogItems:[],permissions:{canMove:false,canManage:false,canImport:false,canCreate:false}});
  if(url.pathname==='/api/catalog')return response({products:[],revisions:[],lines:[],items:[],modules:[],parts:[]});
  return response({records:[],plans:[],releases:[],transfers:[],requests:[],history:[],personnel:[],orders:[],executors:[],sources:[],batches:[],dispatches:[],permissions:{recordWarehouseIds:[],approveWarehouseIds:[],canQc:false},nextCursor:null});
};
function Fixture(){
  const [role,setRole]=useState(initialRole),[token,setToken]=useState(0),[dark,setDark]=useState(false),[failed,setFailed]=useState(false);
  return <><div className="fixture-controls" style={{position:'relative',zIndex:400,background:'#fff',color:'#253d4b',padding:'8px 14px',display:'flex',gap:12,alignItems:'center',flexWrap:'wrap',fontSize:12}}><label>نقش آزمون محلی <select value={role} onChange={event=>{actor=roles[event.target.value];setRole(event.target.value);history.replaceState({},'',location.pathname);setToken(value=>value+1);}}>{Object.entries(roles).map(([id,role])=><option key={id} value={id}>{role.roleTitle}</option>)}</select></label><button type="button" onClick={()=>{theme=dark?'light':'dark';setDark(!dark);document.documentElement.dataset.bpaTheme=theme;}}>حالت {dark?'روشن':'تاریک'}</button><button type="button" onClick={()=>{offline=!offline;setFailed(offline);}}>اتصال {failed?'وصل':'قطع'} شود</button><span>پیش‌نمایش محلی؛ نوشتن واقعی صفر · <output data-testid="fixture-writes">{writeRequests}</output></span></div><Home key={role+':'+token}/></>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
