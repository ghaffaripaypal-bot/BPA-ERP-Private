import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AssemblyModuleTraceFields} from '../../app/components/AssemblyModuleTraceFields';
import '../../app/globals.css';
import '../../app/release-theme.css';
const sources=[{itemId:'holder-item',name:'هولدر ورودی',role:'holder' as const,available:20,label:'هولدر ورودی موجود'},{itemId:'anvil-item',name:'فک ورودی',role:'anvil' as const,available:20,label:'فک ورودی موجود'}];
const pairs=[{pairId:'pair-1',holderCode:'H01',anvilCode:'A01',label:'جفت قبلی H01 / A01'},{pairId:'pair-2',holderCode:'H02',anvilCode:'A02',label:'جفت قبلی H02 / A02'}];
function Harness(){const[stage,setStage]=useState('لیزر لوله'),[enabled,setEnabled]=useState(true),[message,setMessage]=useState(''),[count,setCount]=useState(2);return <main dir="rtl" className="panel" style={{maxWidth:1100,margin:'16px auto',padding:16}}><label>مرحله آزمون<select value={stage} onChange={event=>setStage(event.target.value)}><option>لیزر لوله</option><option>لیزر کارتریج</option><option>لیزر فک فلزی</option><option>مونتاژ فک فلزی</option></select></label><button type="button" onClick={()=>setEnabled(value=>!value)}>تغییر فعال بودن</button><button type="button" onClick={()=>setCount(3)}>تعداد سه</button><form onSubmit={event=>{event.preventDefault();setMessage('خطای آزمایشی ذخیره؛ پیش‌نویس حفظ شود.')}}><AssemblyModuleTraceFields moduleName={stage} totalCount={count} sources={sources} pairs={pairs} enabled={enabled}/><button type="submit">ثبت آزمایشی</button>{message&&<p role="alert">{message}</p>}</form></main>}
createRoot(document.getElementById('root')!).render(<Harness/>);
