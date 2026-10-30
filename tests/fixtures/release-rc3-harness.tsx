import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {WarehouseView} from '../../app/components/workspaces/WarehouseView';
import {TransfersView} from '../../app/components/workspaces/TransfersView';
import {FormsView} from '../../app/components/workspaces/FormsView';
import '../../app/globals.css';
import '../../app/release-theme.css';
const warehouses=[{id:'WH-SRC',code:'WH-ASSEMBLY',name:'انبار مونتاژ آزمایشی',warehouseType:'general',isActive:1,keeperUserId:'TEST',keeperName:'آزمون'},{id:'WH-DST',code:'WH-FP',name:'انبار محصول نهایی آزمایشی',warehouseType:'finished',isActive:1,keeperUserId:'TEST',keeperName:'آزمون'}];
const item={id:'ITEM',warehouseId:'WH-SRC',itemName:'قطعه آزمایشی',unit:'عدد',currentQty:100,minQty:0,reorderQty:0,supplier:'',lotNumber:'TEST-LOT',barcode:'',itemCategory:'',catalogItemId:'CAT',lastMovementAt:'1405/06/20'};
let postCount=0;
const params=new URLSearchParams(location.search);
window.fetch=async (input,options)=>{
 const target=String(input),method=options?.method || 'GET';
 if(method==='POST'){
  postCount++;document.getElementById('captured')!.textContent=JSON.stringify(JSON.parse(String(options?.body)),null,2);
  document.getElementById('post-count')!.textContent=String(postCount);
  return Response.json({record:{id:'TEST-SAVED'}});
 }
 if(target.includes('module-output-sources'))return params.has('sourceError')?Response.json({error:'خطای آزمایشی دریافت منبع'},{status:500}):Response.json({sources:[{id:'MOD-100',workDate:'1405/06/20',remainingQty:100},{id:'MOD-40',workDate:'1405/06/19',remainingQty:40}]});
 if(target.includes('/api/payroll'))return Response.json({shifts:[{id:'S1',code:'1',name:'شیفت آزمایشی',startTime:'07:00',endTime:'17:00',isActive:1}]});
 return Response.json({});
};
function Harness(){
 const [mode,setMode]=useState('view'),[section,setSection]=useState('warehouse');
 const record=mode==='record',edit=mode==='edit',approve=mode==='approve';
 const user={id:'TEST',username:'test',displayName:'کاربر آزمایشی',roleTitle:'سرپرست تولید',email:'',mobile:'',isActive:1,permissions:['warehouse','transfer','forms'].map(viewId=>({roleTitle:'سرپرست تولید',viewId,canView:1,canRecord:Number(record),canEdit:Number(edit),canApprove:Number(approve)}))};
 const warehouseProps={currentUser:user,users:[user],warehouses,items:[item],catalogItems:[],movements:[],workflowRecords:[],accesses:[],permissions:{canManage:edit,canCreate:record,canImport:record,canMove:record,recordWarehouseIds:record?['WH-SRC']:[]},onChanged:()=>{}} as Parameters<typeof WarehouseView>[0];
 const order={id:'ORDER',orderCode:'WO-TEST',planId:'PLAN',planCode:'PLAN',productName:'استپلر 60P',bomRevisionId:'BOM',bomRevisionNo:1,workDate:'1405/06/20',targetCount:100,remainingCount:100,responsibleName:'کاربر آزمایشی',status:'released',lotNumber:'TEST-LOT',notes:''};
 const formProps={currentUser:user,productionOrders:[order],plans:[{id:'PLAN',planCode:'PLAN',planMonth:'شهریور 1405',productName:'استپلر 60P',targetCount:100,status:'active',lotNumber:'TEST-LOT'}],cleanroomRequests:[],records:[],products:[{id:'PRODUCT',code:'STP-60P',name:'استپلر 60P',family:'استپلر',variant:'60P',bomStatus:'ready',isActive:1}],revisions:[{id:'BOM',productId:'PRODUCT',revisionNo:1,status:'active'}],bomLines:[],personnel:[],productionCriteriaTemplates:[],warehouses,items:[],onChanged:async()=>{}} as unknown as Parameters<typeof FormsView>[0];
 return <main dir="rtl" style={{padding:16,maxWidth:1360,margin:'auto',fontFamily:'Vazir'}}>
  <h1>آزمون محلی — داده‌های ساختگی</h1><nav className="row-actions">{[['warehouse','انبار'],['transfer','انتقال'],['forms','خروج استپلر']].map(([id,label])=><button key={id} onClick={()=>setSection(id)}>{label}</button>)}</nav>
  <label>مجوز آزمایشی<select aria-label="مجوز آزمایشی" value={mode} onChange={e=>setMode(e.target.value)}><option value="view">فقط مشاهده</option><option value="record">ثبت بدون ویرایش</option><option value="edit">ویرایش بدون ثبت</option><option value="approve">فقط تأیید</option></select></label>
  <div data-testid="tested-view" key={`${section}-${mode}`}>{section==='warehouse'?<WarehouseView {...warehouseProps}/>:section==='forms'?<FormsView {...formProps}/>:<TransfersView currentUser={user} warehouses={warehouses} items={[item] as Parameters<typeof TransfersView>[0]['items']} transfers={[]} releases={[]} permissions={{recordWarehouseIds:record?['WH-SRC']:[],approveWarehouseIds:approve?['WH-DST']:[],canQc:false}} onChanged={async()=>{}}/>}</div>
  <p>تعداد درخواست ثبت آزمایشی: <b id="post-count">{postCount}</b></p><pre id="captured" dir="ltr" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}/>
 </main>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
