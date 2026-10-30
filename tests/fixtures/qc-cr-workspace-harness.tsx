import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {QcWorkspace} from '../../app/sections/QcWorkspace';
import {Time24Picker} from '../../app/components/Time24Picker';
import {CleanroomRequestsView} from '../../app/components/workspaces/CleanroomRequestsView';
import {FormsView} from '../../app/components/workspaces/FormsView';
import '../../app/globals.css';
import '../../app/release-theme.css';
const products=[{id:'P',code:'P10',name:'تروکار 10 دوقلو',family:'تروکار',variant:'10D',isActive:1,bomStatus:'ready'}];
const revisions=[{id:'B',productId:'P',revisionNo:1,status:'active'}];
const stock=[{id:'I',catalogItemId:'C',catalogCode:'C10',code:'C10',name:'قطعه آزمایشی تروکار',itemName:'قطعه آزمایشی تروکار',unit:'عدد',lotNumber:'TEST-LOT',currentQty:100,warehouseCode:'WH-CLEAN'}];
const lines=[{id:'L',bomRevisionId:'B',itemName:stock[0].name,itemCode:'C10',catalogItemId:'C',section:'مونتاژ',quantity:'1',unit:'عدد',notes:''}];
const orders=['A','B'].map(id=>({id,orderCode:'WO-'+id,planId:'PLAN-'+id,planCode:'PLAN-'+id,productName:products[0].name,bomRevisionId:'B',bomRevisionNo:1,workDate:'1405/06/20',targetCount:100,responsibleName:'آزمایشی',status:'released',lotNumber:'LOT-'+id}));
const templates=[{id:'T',name:'قالب صرفاً آزمایشی',stage:'injection',catalogItemId:'C',sourceType:'injection',isActive:1,ready:1,governanceStatus:'Official Controlled Current',layoutJson:'{}',items:[{id:'N',criterion:'وزن',specification:'10±1',resultType:'number',minValue:9,maxValue:11,isRequired:1,unit:'گرم'},{id:'V',criterion:'ظاهر',specification:'بدون شکستگی',resultType:'pass_fail',isRequired:1}]}];
const data={templates,inspections:[],moduleSources:[],personnel:[{id:'O',fullName:'اپراتور تزریق آزمایشی',personnelNo:'1',jobTitle:'تزریق‌کار'},{id:'OTHER',fullName:'اپراتور مونتاژ آزمایشی',personnelNo:'2',jobTitle:'مونتاژکار'}],permissions:{canInspect:true},lookups:{stock,products,modules:[],parts:[],definitions:['machine','mold','material'].map(category=>({id:category,category,code:category,name:'آزمایشی '+category}))}};
let posts=0;
window.fetch=async(input,options)=>{
 const path=String(input);
 if(options?.method==='POST'){
   const payload=JSON.parse(String(options.body));posts++;
   document.getElementById('captured')!.textContent=JSON.stringify(payload,null,2);
   document.getElementById('post-count')!.textContent=String(posts);
   if(path.includes('qc-inspections'))return Response.json({...data,inspections:[{...payload,id:'TEST-QC',inspectionNo:'TEST-QC',sampleSize:payload.visits.reduce((s:number,v:{sampleSize:number})=>s+v.sampleSize,0),results:payload.results,scrapDetails:'[]'}]});
   return Response.json({record:{id:'TEST-SAVED'},documentId:'TEST-CR'});
 }
 if(path.includes('qc-inspections'))return Response.json(data);
 if(path.includes('payroll'))return Response.json({shifts:[{id:'S',code:'1',name:'آزمایشی',isActive:1,startTime:'07:00',endTime:'17:00'}]});
 if(path.includes('output-warehouses'))return Response.json({warehouses:[{id:'PACK',code:'WH-PACK',name:'بسته‌بندی آزمایشی'}]});
 if(path.includes('operations'))return Response.json({status:'unknown'});
 return Response.json({});
};
const DatePicker=({label,value,onChange}:{label:string;value:string;onChange:(v:string)=>void})=><label>{label}<input value={value} onChange={e=>onChange(e.currentTarget.value)}/></label>;
function Harness(){
 const [tab,setTab]=useState('qc');
 const user={id:'TEST',username:'test',displayName:'یزدان آزمایشی',roleTitle:'سرپرست تولید',permissions:['forms','cleanroom-requests'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:0,canApprove:0}))};
 const common={products,revisions,bomLines:lines,currentUser:user,orders,productionOrders:orders,cleanroomStock:stock,requests:[],history:[],onChanged:async()=>{}};
 return <main className="content" dir="rtl" style={{margin:'auto',maxWidth:1400,padding:20}}><h2>فقط آزمون محلی؛ بدون داده واقعی</h2><nav>{[['qc','QC تزریق'],['cr','درخواست CR'],['forms','خروج محصول']].map(([id,label])=><button key={id} onClick={()=>setTab(id)}>{label}</button>)}</nav>
 <details><summary>آزمون بازنشانی ساعت</summary><form onSubmit={e=>{e.preventDefault();document.getElementById('time-result')!.textContent=String(new FormData(e.currentTarget).get('testTime'));}}><Time24Picker name="testTime" label="آزمون ساعت" defaultValue="08:15"/><button type="reset">بازنشانی ساعت</button><button type="submit">بررسی ساعت</button><output id="time-result"/></form></details>
 {tab==='qc'?<QcWorkspace section="injection" DatePicker={DatePicker} onChanged={async()=>{}}/>:tab==='cr'?<CleanroomRequestsView {...common as unknown as Parameters<typeof CleanroomRequestsView>[0]}/>:<FormsView {...{...common,plans:orders.map(o=>({...o,id:o.planId,status:'active',startDate:'1405/06/20',dueDate:'1405/06/25',planMonth:'شهریور 1405'})),records:[],cleanroomRequests:[],personnel:[],productionCriteriaTemplates:[],warehouses:[],items:[]} as unknown as Parameters<typeof FormsView>[0]}/>}
 <p>تعداد ثبت آزمایشی: <b id="post-count">{posts}</b></p><pre id="captured" dir="ltr" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}/>
 </main>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
