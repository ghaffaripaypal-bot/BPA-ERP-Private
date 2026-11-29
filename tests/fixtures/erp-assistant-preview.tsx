import { useEffect, useState } from 'react';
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
const stockViews=[
  {title:'نمای کلی',href:'/?demo=stock&mode=chat'},
  {title:'محصولات و ساختار محصول',href:'/?view=bom'},
  {title:'ماندهٔ انبار',href:'/?view=warehouse&section=stock'},
];
const requested=query.get('view');
const demo=query.get('demo')||'planner';
const warehouseSection=query.get('section');
const stockDemo=demo==='stock'||requested==='bom'||requested==='warehouse';
const navigation=stockDemo?stockViews:views;
const active=navigation.find(view=>new URLSearchParams(view.href.slice(2)).get('view')===requested)||navigation[0];
const conversation=query.get('mode')==='chat';

async function readTool(call:ErpAssistantCall,signal:AbortSignal):Promise<ErpAssistantResult>{
  const response=await fetch('/__erp-assistant-preview/run',{
    method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'},
    body:JSON.stringify(call), signal,
  });
  return response.json();
}

const links=()=>navigation.map(view=><a key={view.href} href={view.href} aria-current={view===active?'page':undefined}>{view.title}</a>);

function DemoStockSource() {
  const [rows,setRows]=useState<{warehouseCode:string;warehouseName:string;quantity:number;unit:string}[]>([]);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    void fetch('/__erp-assistant-preview/stock',{signal:controller.signal}).then(async response=>{
      if(!response.ok)throw Error('Source unavailable');
      const result=await response.json();
      if(!controller.signal.aborted)setRows(result.rows);
    }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[]);
  return <section className="bpa-surface assistant-preview-source-page">
    <h2>فورسپس سایز ۲۳ <bdi dir="ltr">PA-BF-23</bdi></h2>
    {failed&&<p role="alert">ماندهٔ آزمایشی قابل خواندن نیست.</p>}
    {rows.length>0&&<table>
      <thead><tr><th>انبار</th><th>ماندهٔ فیزیکی</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.warehouseCode}>
        <td>{row.warehouseName}</td><td>{row.quantity.toLocaleString('fa-IR')} {row.unit}</td>
      </tr>)}</tbody>
    </table>}
    <a href={stockViews[0].href}>بازگشت به دستیار</a>
  </section>;
}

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
          <option value="stock">حساب نمونهٔ انبار</option>
          <option value="expired">نشست منقضی</option>
        </select></label>
      </header>
      <main className={'assistant-preview-main'+(stockDemo?' assistant-preview-stock':'')}>
        <h1>{requested==='warehouse'&&warehouseSection==='catalog'?'شناسنامهٔ کالاهای انبار':active.title}</h1>
        <p className="assistant-preview-notice">پیش‌نمایش محلی با دادهٔ آزمایشی</p>
        {requested==='warehouse'&&warehouseSection==='stock' ? <DemoStockSource /> : stockDemo ? <div className="assistant-preview-cards">
          <section className="bpa-surface">
            <h2>محصولات و ساختار محصول</h2>
            <p>تروکار ۱۰ دوقلو<br /><bdi dir="ltr">BPD-10</bdi></p>
            <p>فورسپس سایز ۲۳<br /><bdi dir="ltr">PA-BF-23</bdi></p>
            <a href={stockViews[1].href}>مشاهدهٔ محصولات</a>
          </section>
          <section className="bpa-surface">
            <h2>انبارهای نمونه</h2>
            <p>انبار محصول نهایی نمونه</p>
            <p>انبار بسته‌بندی نمونه</p>
            <a href={stockViews[2].href}>مشاهدهٔ ماندهٔ انبار</a>
          </section>
        </div> : <div className="assistant-preview-cards">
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
        </div>}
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
