import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {QcWorkspace} from '../../app/sections/QcWorkspace';
import {QcTraceForm} from '../../app/sections/QcTraceForm';
import '../../app/globals.css';
import '../../app/release-theme.css';
const products=[{id:'P1',code:'TEST1',name:'محصول اول آزمایشی',family:'تروکار'},{id:'P2',code:'TEST2',name:'محصول دوم آزمایشی',family:'تروکار'}];
const catalog=[{id:'C1',code:'TEST-C1',name:'قطعه اول آزمایشی'},{id:'C2',code:'TEST-C2',name:'قطعه دوم آزمایشی'}];
const modules=[{productId:'P1',productName:products[0].name,productFamily:'تروکار',moduleName:'بدنه آزمایشی',workKind:'module'},{productId:'P1',productName:products[0].name,productFamily:'تروکار',moduleName:'پرس آزمایشی',workKind:'operation'}];
const template=(id:string,extra:object)=>({id,name:'قالب '+id,isActive:1,ready:1,governanceStatus:'Official Controlled Current',layoutJson:'{}',items:[{id:'R-'+id,criterion:'پارامتر '+id,specification:'صرفاً آزمون نرم‌افزار',resultType:'pass_fail',isRequired:1}],...extra});
const templates=[...['final','injection','imported'].flatMap(stage=>[1,2].map(i=>template(stage+i,stage==='final'?{stage,productId:'P'+i,productFamily:'تروکار'}:{stage:stage==='imported'?'incoming':stage,sourceType:stage,catalogItemId:'C'+i}))),...modules.map((m,i)=>template('process'+i,{stage:'in_process',productId:m.productId,productFamily:m.productFamily,modulePattern:m.moduleName}))];
const scenario=new URLSearchParams(location.search);
const reader=scenario.has('reader');
const data={templates,inspections:[],moduleSources:[],personnel:[{id:'O',fullName:'اپراتور آزمایشی',personnelNo:'TEST',jobTitle:'مونتاژ تزریق'}],permissions:{canInspect:!reader},lookups:{catalog,stock:[{id:'S1',catalogItemId:'C1',code:'TEST-C1',name:'قطعه اول آزمایشی',lotNumber:'',warehouseCode:'TEST',supplier:'تأمین‌کننده آزمایشی'}],products,modules,parts:[],definitions:['machine','mold','material'].map(category=>({id:category,category,code:category,name:'آزمایشی'}))}};
const storedInspections=()=>JSON.parse(localStorage.getItem('qc-fixture-inspections')||'[]');
const oldInspection={id:'old',inspectionNo:'QC-OLD',stage:'final',lotNumber:'OLD-LOT',receivedQty:20,sampleSize:2,results:[],visits:[]};
const traceProduct={id:'TRACE-P',code:'BPS-10',name:'محصول ردیابی آزمایشی'};
let traceForm={id:'TR1',root_id:'TR1',revision:1,product_id:traceProduct.id,product_name:traceProduct.name,lot_number:'TRACE-LOT',counter:'TRACE-COUNTER',invoice_no:'0001-TRACE',values_json:JSON.stringify(Object.fromEntries(['A','B','C','D'].map(column=>[column,{value:`TEST-${column}`,detail:'',date:''}])))};
let posts=0;
window.fetch=async(input,options)=>{
 if(String(input).startsWith('/api/qc-trace-forms')){
  if(options?.method==='POST'){
   const payload=JSON.parse(String(options.body));
   document.getElementById('captured')!.textContent=JSON.stringify(payload);
   traceForm={...traceForm,invoice_no:payload.invoiceNo,revision:traceForm.revision+1,values_json:JSON.stringify(payload.values)};
   return Response.json({rootId:traceForm.root_id,revision:traceForm.revision});
  }
  return Response.json({products:[traceProduct],forms:[traceForm],canRecord:!reader});
 }
 if(options?.method==='POST'){
  const p=JSON.parse(String(options.body));document.getElementById('captured')!.textContent=JSON.stringify(p);document.getElementById('post-count')!.textContent=String(++posts);
  const inspection={...p,id:'TEST',inspectionNo:'QC-TEST',scrapDetails:'[]'};
  localStorage.setItem('qc-fixture-inspections',JSON.stringify([inspection]));
  return Response.json({...data,inspections:[inspection]});
 }
 const query=new URL(String(input),location.origin).searchParams;
 if(query.has('history'))return Response.json({inspections:[...storedInspections(),oldInspection].filter(row=>row.stage===query.get('stage'))});
 return Response.json(data);
};
const DatePicker=({label,value,onChange}:{label:string;value:string;onChange:(v:string)=>void})=><label>{label}<input value={value} onChange={e=>onChange(e.currentTarget.value)}/></label>;
function Harness(){const [section,setSection]=useState('final');return <main dir="rtl" style={{maxWidth:1250,margin:'auto',padding:16}}><h2>آزمون محلی QC — اطلاعات ساختگی</h2><nav>{[['final','محصول نهایی'],['injection','قطعات تزریقی'],['imported','قطعات وارداتی'],['in_process','حین تولید'],['incoming','اقلام ورودی']].map(([id,label])=><button key={id} onClick={()=>setSection(id)}>{label}</button>)}</nav><QcWorkspace section={section} DatePicker={DatePicker} onChanged={async()=>{}}/><output id="post-count">0</output><pre id="captured" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}/></main>}
createRoot(document.getElementById('root')!).render(scenario.has('trace')?<main><QcTraceForm/><pre id="captured" hidden/></main>:<Harness/>);
