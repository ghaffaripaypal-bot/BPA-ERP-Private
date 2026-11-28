import { createRoot } from 'react-dom/client';
import ErpAssistantPanel, { type ErpAssistantCall, type ErpAssistantResult } from '../../app/components/ErpAssistantPanel';
import ErpAssistantEntry from '../../app/components/ErpAssistantEntry';
import '../../app/theme-tokens.css';
import '../../app/design-system.css';
import './erp-assistant-preview.css';

if(location.hostname!=='127.0.0.1')throw Error('Loopback preview only');
if(matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.dataset.bpaTheme='dark';

const query=new URLSearchParams(location.search);
const views=[
  {title:'نمای کلی',href:'/?view=dashboard'},
  {title:'برنامهٔ تولید',href:'/?view=plan'},
  {title:'پیشنهاد هفتگی تزریق',href:'/?view=material-needs&planning=suggestion'},
];
const requested=query.get('view');
const active=views.find(view=>new URLSearchParams(view.href.slice(2)).get('view')===requested)||views[0];
const demo=query.get('demo')||'planner';
const conversation=query.get('mode')==='chat';

async function readTool(call:ErpAssistantCall,signal:AbortSignal):Promise<ErpAssistantResult>{
  const response=await fetch('/__erp-assistant-preview/run',{
    method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'},
    body:JSON.stringify(call), signal,
  });
  return response.json();
}

const links=()=>views.map(view=><a key={view.href} href={view.href} aria-current={view===active?'page':undefined}>{view.title}</a>);

function Demo(){
  return (
    <>
      <header className="assistant-preview-header">
        <div className="assistant-preview-brand"><span dir="ltr">BPA ERP</span></div>
        <nav aria-label="برنامه‌ریزی تولید" className="assistant-preview-nav">{links()}</nav>
        <label className="assistant-preview-account">نشست نمونه<select aria-label="نشست نمونه" value={demo} onChange={event=>{
          const search=new URLSearchParams(location.search);
          search.set('demo',event.target.value);
          location.assign('/?'+search);
        }}>
          <option value="planner">برنامه‌ریز</option>
          <option value="limited">حساب بدون مجوز</option>
          <option value="expired">نشست منقضی</option>
        </select></label>
      </header>
      <main className="assistant-preview-main">
        <h1>{active.title}</h1>
        <p className="assistant-preview-notice">پیش‌نمایش محلی با دادهٔ آزمایشی</p>
        <div className="assistant-preview-cards">
          <section className="bpa-surface">
            <h2>پیشنهاد هفتگی تزریق</h2>
            <p>علت توقف ردیف‌ها در هفتهٔ <bdi>۱۴۰۵/۰۹/۱۴</bdi> قابل بررسی است.</p>
            <a href={views[2].href}>باز کردن پیشنهاد تزریق</a>
          </section>
          <section className="bpa-surface">
            <h2>کسری قطعات برنامهٔ تولید</h2>
            <p>برنامهٔ آزمایشی آذر با کد <bdi dir="ltr">AP-DEMO-09</bdi>.</p>
            <a href={views[1].href}>باز کردن برنامهٔ تولید</a>
          </section>
        </div>
      </main>
      <nav className="assistant-preview-mobile" aria-label="دسترسی سریع موبایل">{links()}</nav>
      {conversation
        ? <ErpAssistantEntry />
        : <ErpAssistantPanel readTool={readTool} />}
    </>
  );
}

const root=document.getElementById('root');
if(!root)throw Error('Preview root is absent');
createRoot(root).render(<Demo/>);
