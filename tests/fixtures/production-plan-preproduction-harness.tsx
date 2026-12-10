// Local synthetic preproduction UI fixture backed by SQLite API, never production network.
import {useCallback,useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
import {
 OrderPlanScenario,
 OrderPlanShortage,
 ProductionPlanShortage,
 type PlanShortage,
} from '../../app/components/ProductionPlanShortage';

if(location.hostname!=='127.0.0.1')throw Error('Local fixture only');

function Harness(){
 const [theme,setTheme]=useState<'light'|'dark'>('light');
 const [planSummary,setPlanSummary]=useState<PlanShortage|undefined>(undefined);
 const [monthlyLoading,setMonthlyLoading]=useState<boolean>(true);
 const [monthlyError,setMonthlyError]=useState<string>('');
 const [revision,setRevision]=useState<number>(1);

 useEffect(()=>{
  document.documentElement.dataset.bpaTheme=theme;
 },[theme]);

 const loadMonthly=useCallback(async()=>{
  setMonthlyLoading(true);
  setMonthlyError('');
  try{
   const response=await fetch('/api/production-plan-shortages');
   const body=await response.json() as {plans?:PlanShortage[];error?:string};
   if(!response.ok)throw Error(body?.error||'خطا در دریافت کسری ماهانه');
   const target=body.plans?.find(plan=>plan.planId==='PLAN-BPD5')||body.plans?.[0];
   setPlanSummary(target);
  }catch(cause){
   setMonthlyError(cause instanceof Error?cause.message:'خطا در دریافت کسری ماهانه');
  }finally{
   setMonthlyLoading(false);
  }
 },[]);

 useEffect(()=>{void loadMonthly();},[loadMonthly]);

 return <main className="content" style={{maxWidth:'1220px'}} dir="rtl">
  <div className="panel" style={{marginBottom:'16px'}}>
   <div className="panel-head">
    <div>
     <h1>نمای پیش‌تولیدهای انبار مونتاژ</h1>
     <p className="preproduction-subtitle">تست محیط واقعی با API و پایگاه‌دادهٔ آزمایشی · دوقلو ۵ استیل (BOM1)</p>
    </div>
    <div style={{display:'flex',gap:'8px',flexWrap:'wrap'}}>
     <button type="button" className="secondary" data-theme-toggle onClick={()=>setTheme(t=>t==='light'?'dark':'light')}>
      {theme==='light'?'حالت تاریک':'حالت روشن'}
     </button>
     <button type="button" className="secondary" onClick={()=>{setRevision(r=>r+1);void loadMonthly();}}>
      تازه‌سازی کامل
     </button>
    </div>
   </div>
  </div>

  <div data-test-announcement>
   <OrderPlanScenario
    planId="PLAN-BPD5"
    bomRevisionId="BPD5-BOM1"
    targetCount={1000}
    revision={revision}
    productName="تروکار 5 دوقلو"
    planCode="AP-1405-09"
    planMonth="آذر ۱۴۰۵"
    planTargetCount={2000}
    bomName="BOM1"
    bomRevisionNo={1}
   />
  </div>

  <div data-test-order-monthly style={{marginTop:'18px'}}>
   <OrderPlanShortage
    dueDate="1405/09/25"
    today="1405/09/15"
    summary={planSummary}
    loading={monthlyLoading}
    error={monthlyError}
    onRefresh={()=>{void loadMonthly();}}
   />
  </div>

  <section className="panel" style={{marginTop:'18px'}} data-test-plan-monthly aria-label="کسری در جدول برنامه ماهانه">
   <div className="panel-head">
    <h3>نمای برنامه ماهانه (جدول برنامه‌ها)</h3>
   </div>
   <ProductionPlanShortage
    dueDate="1405/09/25"
    today="1405/09/15"
    summary={planSummary}
    loading={monthlyLoading}
    error={monthlyError}
   />
  </section>
 </main>;
}

const container=document.getElementById('root');
if(!container)throw Error('Synthetic preproduction harness root missing');
createRoot(container).render(<Harness/>);
