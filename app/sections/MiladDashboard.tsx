'use client';

import {useEffect,useState,type ReactNode} from 'react';
import {JalaliDatePicker} from '../components/workspaces/WorkspaceShared';
import {cleanroomProductionReport} from '../lib/cleanroom-production-report.mjs';
import {reportDate} from '../lib/management-report-filters.mjs';
import {productionMonthForDate} from '../lib/production-period.mjs';
import {canReadScopedKpis} from '../lib/report-plan-scope-client.mjs';
import {loadManagerOverview,type ManagerOverviewData} from '../lib/manager-overview-data.mjs';
import {dashboardJson,dashboardRange,dashboardWorkflow,finishedStock,injectionDashboard,monthlyDashboard} from '../lib/milad-dashboard.mjs';
import {formatStockQuantity} from '../lib/stock-quantity.mjs';
import './milad-dashboard.css';

type Actor = {id:string;displayName:string;roleTitle:string};
type Range = {from:string;to:string};
type Mode = 'day'|'week'|'month'|'custom';
type Read<T> = {status:'pending'|'ready'|'error'|'denied'; value?:T; message?:string};
type QueueItem = {id:string;label:string;detail?:string;href:string};
type QueueGroup = {count:number|null;items:QueueItem[]};
type Queue = {decisions:QueueGroup;tasks:QueueGroup & {overdue:number|null};mentions:QueueGroup;projects:{count:number|null}|null};
type Purchase = {id:string;requestNo:string;subject:string;status:string;lines:{id:string;name:string;unit:string;remaining:string|null}[]};
type Stock = ReturnType<typeof finishedStock>;

const format = new Intl.NumberFormat('fa-IR');
const number = (value:number|null|undefined) => value==null?'نامشخص':format.format(value);
const fa = (value:string) => value.replace(/\d/g, digit=>'۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
const href = (view:string,params:Record<string,string>={}) => '/?'+new URLSearchParams({view,...params});
const modes: [Mode,string][] = [['day','روزانه'],['week','هفتگی'],['month','ماهانه'],['custom','بازهٔ دلخواه']];
const purchaseStatus:Record<string,string> = {
  pending:'در انتظار بررسی',under_review:'در حال بررسی',approved:'تأییدشده',purchasing:'در حال خرید',
  awaiting_confirmation:'در انتظار تأیید خرید',purchased:'بدون رسید',partially_received:'دریافت ناقص',
};

function useDashboardRead<T>(key:string,allowed:boolean,load:(signal:AbortSignal)=>Promise<T>):Read<T>{
  const [state,setState]=useState<{key:string;read:Read<T>}>({key:'',read:{status:'pending'}});
  useEffect(()=>{
    if(!allowed)return;
    const controller=new AbortController();
    void load(controller.signal).then(value=>{
      if(!controller.signal.aborted)setState({key,read:{status:'ready',value}});
    }).catch(error=>{
      if(!controller.signal.aborted)setState({key,read:{status:'error',message:error instanceof Error?error.message:'دریافت اطلاعات انجام نشد.'}});
    });
    return ()=>controller.abort();
  // The key covers every request dependency and the account/capability scope.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[key,allowed]);
  return !allowed?{status:'denied'}:state.key===key?state.read:{status:'pending'};
}

function DataState<T>({read,children}:{read:Read<T>;children:(data:T)=>ReactNode}){
  if(read.status==='ready'&&read.value!==undefined)return children(read.value);
  const message=read.status==='pending'?'در حال دریافت…':read.status==='denied'?'دسترسی این بخش فعال نیست.':read.message;
  return <p className="milad-muted" role={read.status==='error'?'alert':'status'}>{message}</p>;
}

function Panel({title,note,link,children,action,className=''}:{title:string;note?:string;link?:{href:string;label:string};children:ReactNode;action?:ReactNode;className?:string}){
  return <article className={`milad-panel ${className}`}>
    <div className="milad-panel-head">
      <div><h2>{title}</h2>{note&&<p>{note}</p>}</div>
      {action??(link&&<a href={link.href}>{link.label} ←</a>)}
    </div>
    {children}
  </article>;
}

function GraphRows({rows,tone='orange'}:{rows:{id:string;name:string;quantity:number|null}[];tone?:'orange'|'navy'}){
  const max=Math.max(1,...rows.map(row=>row.quantity??0));
  if(rows.length===0)return <p className="milad-muted">در این بازه ثبتی وجود ندارد.</p>;
  return <div className="milad-graph">
    {rows.slice(0,4).map(row=><div className="milad-graph-row" key={row.id}>
      <span>{row.name}</span><span className="milad-track" aria-hidden="true"><i className={tone} style={{width:((row.quantity??0)/max*100)+'%'}}/></span>
      <b>{number(row.quantity)}</b>
    </div>)}
  </div>;
}

function WorkQueue({read,canViewProjects}:{read:Read<Queue>;canViewProjects:boolean}){
  const [open,setOpen]=useState<'decisions'|'tasks'|'mentions'|null>(null);
  return <Panel title="کارتابل من">
    <DataState read={read}>{data=><>
      <div className="milad-queue">
        {([
          ['decisions','منتظر تصمیم من','اقدام‌های واگذارشده برای تأیید یا رد'],
          ['tasks','کارهای من',data.tasks.overdue==null?'کارهای باز':number(data.tasks.overdue)+' کار با مهلت گذشته'],
          ['mentions','منشن‌های من','منشن‌های خوانده‌نشده'],
        ] as const).map(([id,title,subtitle])=><button key={id} type="button" className="milad-queue-card" aria-expanded={open===id} aria-controls="milad-work-preview" onClick={()=>setOpen(current=>current===id?null:id)}>
          <b>{title} <strong>{number(data[id].count)}</strong></b><small>{subtitle}</small>
        </button>)}
        {canViewProjects&&<a className="milad-queue-card" href={href('tasks')}><b>پروژه‌ها و وظایف {data.projects?.count!=null&&<strong>{number(data.projects.count)}</strong>}</b><small>وضعیت پروژه‌ها و وظایف ←</small></a>}
      </div>
      {open&&<ul id="milad-work-preview" className="milad-list">
        {data[open].items.map(item=><li key={item.id}><a href={item.href}>{item.label}</a>{item.detail&&<small>{item.detail}</small>}</li>)}
        {!data[open].items.length&&<li className="milad-muted">{data[open].count===0?'موردی در این بخش نیست.':'اطلاعات فهرست در دسترس نیست.'}</li>}
      </ul>}
    </>}</DataState>
  </Panel>;
}

function MonthlyComparison({read,period}:{read:Read<ManagerOverviewData['production']>;period:string}){
  const label=productionMonthForDate(period+'/01');
  return <Panel title="عملکرد کلین‌روم در برابر برنامهٔ ماهانه" note={fa(label)+' · فقط تولید متصل به برنامه در همین ماه'} link={{href:href('reports',{overview:'production',overview_period:period}),label:'گزارش برنامه'}}>
    <DataState read={read}>{production=>{
      const rows=monthlyDashboard(production.rows);
      const visible=rows.slice(0,5);
      const max=Math.max(1,...visible.flatMap(row=>[row.target??0,row.produced??0]));
      return <>
        {production.status!=='ready'&&<p className="milad-muted" role="status">{production.message}</p>}
        {visible.length>0?<table className="milad-compare">
          <thead><tr><th scope="col">محصول</th><th scope="col">هدف ماه</th><th scope="col">تولید ثبت‌شده</th><th scope="col">مانده</th></tr></thead>
          <tbody>{visible.map(row=><tr key={row.id}><th scope="row">{row.name}</th>
            <td><span className="milad-bar-value"><span className="milad-track" aria-hidden="true"><i className="navy" style={{width:((row.target??0)/max*100)+'%'}}/></span>{number(row.target)}</span></td>
            <td><span className="milad-bar-value"><span className="milad-track" aria-hidden="true"><i className="orange" style={{width:((row.produced??0)/max*100)+'%'}}/></span>{number(row.produced)}</span></td>
            <td className="milad-remaining">{number(row.remaining)}</td></tr>)}</tbody>
        </table>:production.status==='ready'&&<p className="milad-muted">برای این ماه برنامه‌ای پیدا نشد.</p>}
        {!production.unlinkedPeriodProduction?.complete?<p className="milad-muted">تولید بدون اتصال به برنامه: نامشخص</p>:production.unlinkedPeriodProduction.record_count>0&&
          <p className="milad-muted">تولید بدون اتصال به برنامه: {number(production.unlinkedPeriodProduction.produced)} عدد</p>}
      </>;
    }}</DataState>
  </Panel>;
}

export function MiladDashboard({user,allowedViews}:{user:Actor;allowedViews:Set<string>}){
  const today=reportDate(new Date().toISOString());
  const [mode,setMode]=useState<Mode>('month');
  const [selected,setSelected]=useState(today);
  const [end,setEnd]=useState(today);
  const [machine,setMachine]=useState('');
  const [revision,setRevision]=useState(0);
  const range:Range|null=dashboardRange(mode,selected,end);
  const period=(mode==='custom'&&range?range.from:selected||today).slice(0,7);
  const refreshKey=user.id+':'+revision;
  const canReadReports=allowedViews.has('reports');
  const workflow=useDashboardRead(refreshKey+':'+range?.from+':'+range?.to,canReadReports&&!!range,signal=>dashboardWorkflow(fetch,range!,signal));
  const monthly=useDashboardRead(refreshKey+':'+period,canReadReports&&canReadScopedKpis(user)&&Boolean(range),async signal=>{
    const data=await loadManagerOverview(fetch,{period,userId:user.id,capabilities:{production:true,materials:false,tasks:false},signal});
    if(data.production.status==='denied'||data.production.status==='error')throw Error(data.production.message);
    return data.production;
  });
  const stock=useDashboardRead<Stock>(refreshKey,allowedViews.has('warehouse'),async signal=>{
    const data=await dashboardJson(fetch,'/api/warehouses?section=stock&report=1&warehouseType=finished',signal);
    if(!Array.isArray(data.items)||!Array.isArray(data.warehouses))throw Error('پاسخ موجودی معتبر نیست.');
    return finishedStock(data.warehouses,data.items);
  });
  const purchases=useDashboardRead<{count:number;requests:Purchase[]}>(refreshKey,allowedViews.has('purchase'),async signal=>{
    const data=await dashboardJson(fetch,'/api/purchase-requests?dashboard=1',signal);
    if(!Number.isSafeInteger(data?.count)||!Array.isArray(data?.requests))throw Error('پاسخ فهرست خرید معتبر نیست.');
    return data;
  });
  const queue=useDashboardRead<Queue>(refreshKey,true,async signal=>{
    const data=await dashboardJson(fetch,'/api/milad-dashboard/work',signal);
    if(![data?.decisions,data?.tasks,data?.mentions].every(group=>Array.isArray(group?.items)))throw Error('پاسخ کارتابل معتبر نیست.');
    return data;
  });
  const cleanroom=workflow.value&&range?cleanroomProductionReport(workflow.value.records,range):null;
  const injection=workflow.value&&range?injectionDashboard(workflow.value.records,range,machine,workflow.value.injectionMachines):null;
  const chooseMode=(next:Mode)=>{
    setMode(next);
    if(next==='custom'&&range){setSelected(range.from);setEnd(range.to);}
  };
  const clearMachine=()=>setMachine('');
  const selectDate=(value:string)=>{setSelected(value);clearMachine();};
  const selectEnd=(value:string)=>{setEnd(value);clearMachine();};
  const reportLink=(report:string,extra:Record<string,string>={})=>href('reports',{report,...(range||{}),...extra});
  const stockLink=href('warehouse',{section:'stock',...(stock.value?.warehouseIds.length===1?{stockWarehouse:stock.value.warehouseIds[0]}:{})});

  return <section className="milad-dashboard" dir="rtl" aria-label="داشبورد میلاد">
    <header className="milad-heading"><div><h1>داشبورد {user.displayName}</h1><p>عملکرد کارخانه و موارد نیازمند پیگیری</p></div>
      <button type="button" className="secondary" onClick={()=>setRevision(value=>value+1)}>تازه‌سازی</button>
    </header>
    <WorkQueue read={queue} canViewProjects={allowedViews.has('tasks')}/>
    {canReadReports&&<>
      <div className="milad-panel milad-filter">
        <div className="milad-modes" role="group" aria-label="بازهٔ آمار تولید">
          {modes.map(([id,label])=><button type="button" key={id} aria-pressed={mode===id} onClick={()=>{chooseMode(id);clearMachine();}}>{label}</button>)}
        </div>
        <div className="milad-dates">
          <JalaliDatePicker label={mode==='custom'?'از تاریخ':'انتخاب تاریخ'} value={selected} onChange={selectDate}/>
          {mode==='custom'&&<JalaliDatePicker label="تا تاریخ" value={end} onChange={selectEnd}/>}
        </div>
        {range&&<small className="milad-range"><bdi dir="ltr">{fa(range.from)}</bdi> تا <bdi dir="ltr">{fa(range.to)}</bdi></small>}
      </div>
      {!range&&<p className="milad-muted" role="alert">تاریخ شروع و پایان معتبر را انتخاب کنید.</p>}
      {range&&<>
        <div className="milad-grid">
          <Panel title="محصولات تولیدشدهٔ کلین‌روم" note="به تفکیک محصول در بازهٔ انتخابی" link={{href:reportLink('cleanroom'),label:'گزارش کلین‌روم'}}>
            <DataState read={workflow}>{()=>cleanroom&&<>
              <p className="milad-value"><strong>{number(cleanroom.quantity)}</strong> عدد <small>{number(cleanroom.groups.length)} محصول</small></p>
              <GraphRows rows={cleanroom.groups.map(row=>({id:row.productName,name:row.productName,quantity:row.quantity})).sort((a,b)=>(b.quantity??-1)-(a.quantity??-1))}/>
            </>}</DataState>
          </Panel>
          <Panel title="آمار تزریق" className="milad-injection" note="خروج ثبت‌شده به تفکیک دستگاه و تاریخ" action={<select aria-label="فیلتر دستگاه تزریق" value={machine} onChange={event=>setMachine(event.target.value)}><option value="">همهٔ دستگاه‌ها</option>{injection?.machines.map(row=><option key={row.id} value={row.id}>{fa(row.name)}</option>)}</select>}>
            <DataState read={workflow}>{()=>injection&&<>
              <p className="milad-value"><strong>{number(injection.total)}</strong> قطعه <small>{number(injection.accepted)} سالم · {number(injection.scrap)} ضایعات</small></p>
              <GraphRows tone="navy" rows={injection.groups.map(row=>({...row,name:fa(row.name),quantity:row.total}))}/>
              {injection.parts.length>0&&<div className="milad-injection-parts">
                <h3>تولید به تفکیک قطعه</h3>
                <ul className="milad-list">{injection.parts.map(row=><li key={row.id}><b>{row.name}</b><span>{number(row.total)} قطعه</span></li>)}</ul>
              </div>}
              <a className="milad-small-link" href={reportLink('injection',machine?{machine,...(injection.machineAlias?{machineAlias:injection.machineAlias}:{})}:{})}>گزارش تزریق ←</a>
            </>}</DataState>
          </Panel>
        </div>
        {canReadScopedKpis(user)&&<MonthlyComparison read={monthly} period={period}/>}
      </>}
    </>}
    <div className="milad-grid">
      {allowedViews.has('warehouse')&&<Panel title="موجودی انبار محصول نهایی" note="ماندهٔ فعلی · مستقل از بازهٔ تولید" link={{href:stockLink,label:'فهرست موجودی'}}>
        <DataState read={stock}>{data=>data.warehouseIds.length===0?<p className="milad-muted">انبار محصول نهایی در دامنهٔ مشاهده در دسترس نیست.</p>:data.rows.length===0?<p className="milad-muted">موجودی ثبت‌شده‌ای پیدا نشد.</p>:
          <ul className="milad-list">{data.rows.slice(0,5).map(row=><li key={row.id}>
            <a href={href('warehouse',{section:'stock',stockWarehouse:row.warehouseId,stockQuery:row.name})}>{row.name}</a>
            <span>{row.quantity===null?'نامشخص':formatStockQuantity(row.quantity)} {row.unit}</span>
          </li>)}</ul>
        }</DataState>
      </Panel>}
      {allowedViews.has('purchase')&&<Panel title="خریدهای دریافت‌نشده" note="مقدار درخواست یا مانده پس از رسیدهای ثبت‌شده" link={{href:href('purchase',{purchase:'requests'}),label:'فهرست خریدها'}}>
        <DataState read={purchases}>{data=>data.count===0?<p className="milad-muted">درخواست دریافت‌نشده‌ای وجود ندارد.</p>:<>
          <p className="milad-muted">{number(data.count)} درخواست باز از نظر دریافت</p>
          <ul className="milad-list milad-purchases">{data.requests.map(row=><li key={row.id}>
            <div><a href={href('purchase',{purchase:'requests',request:row.id})}>{row.subject||row.requestNo}</a><small>{purchaseStatus[row.status]}</small></div>
            <ul>{row.lines.length?row.lines.map(line=><li key={line.id}><span>{line.name}</span><b>{line.remaining===null?'نامشخص':formatStockQuantity(line.remaining)} {line.unit}</b></li>):<li className="milad-muted">ماندهٔ قلم‌ها نامشخص</li>}</ul>
          </li>)}</ul>
        </>}</DataState>
      </Panel>}
    </div>
  </section>;
}
