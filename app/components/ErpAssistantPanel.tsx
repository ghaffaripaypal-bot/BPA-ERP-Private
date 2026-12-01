"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { runErpReadTool } from '../server/erp-read-tools';
import { assistantProviderLabels, type AssistantProviderIdentity } from '../lib/erp-assistant-protocol';
import ErpAssistantConversation from './ErpAssistantConversation';
import ErpAssistantIcon from './ErpAssistantIcon';
import ErpAssistantAliases from './ErpAssistantAliases';
import './erp-assistant-panel.css';

export type ErpAssistantCall =
  | { name: 'injection_weekly_holds'; args: { weekDate: string; month?: string } }
  | { name: 'monthly_production_shortages'; args: { planCode: string } | { month: string } };

export type ErpAssistantResult = Awaited<ReturnType<typeof runErpReadTool>>;
type Success = Extract<ErpAssistantResult, {ok:true}>;
type State = {status:'loading'} | {status:'error'; message:string} | {status:'answer'; answer:Success};
type Question = ErpAssistantCall['name'];
type ReadTool = (call: ErpAssistantCall, signal: AbortSignal) => Promise<ErpAssistantResult>;

const numbers = new Intl.NumberFormat('fa-IR');
const readTime = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone:'Asia/Tehran', dateStyle:'short', timeStyle:'short',
});

function number(value: number | null) {
  return value === null ? 'نامشخص' : numbers.format(value);
}

function Answer({answer}: {answer:Success}) {
  const {data,source}=answer;
  return (
    <section className="erp-assistant-answer" aria-label="نتیجه">
      {'held' in data ? (
        <>
          <p className="erp-assistant-summary">
            هفتهٔ <bdi>{data.weekStart}</bdi> تا <bdi>{data.weekEnd}</bdi>
            <span>{numbers.format(data.totalHeld)} ردیف معطل‌مانده و {numbers.format(data.scheduledRows)} ردیف پیشنهادی</span>
          </p>
          {data.totalHeld === 0 ? <p>در این بازه ردیف معطل‌مانده‌ای پیدا نشد.</p> : (
            <ul className="erp-assistant-results">
              {data.held.map((row,index)=>(
                <li key={row.orderCode+'-'+index}>
                  <h3>{row.partName}</h3>
                  <p className="erp-assistant-meta">دستور <bdi>{row.orderCode}</bdi> · باقی‌مانده {number(row.quantity)}</p>
                  <p>{row.reason}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          <p className="erp-assistant-summary">{numbers.format(data.totalPlans)} ردیف برنامه، {numbers.format(data.incompletePlans)} ردیف با محاسبهٔ ناقص</p>
          {data.totalPlans === 0 ? <p>برنامه‌ای با این کد یا ماه پیدا نشد.</p> : (
            <ul className="erp-assistant-results">
              {data.plans.map((row,index)=>(
                <li key={(row.planCode??'plan')+'-'+index}>
                  <h3>{row.productName}</h3>
                  <p className="erp-assistant-meta">
                    {row.batchCode && <bdi>{row.batchCode}</bdi>}
                    {row.batchCode && row.planCode && row.batchCode!==row.planCode && <span> · </span>}
                    {row.planCode && row.batchCode!==row.planCode && <bdi>{row.planCode}</bdi>}
                    {row.month && <span> · <bdi>{row.month}</bdi></span>}
                  </p>
                  <p>تعداد هدف {number(row.targetCount)} · {numbers.format(row.shortageItems)} قلم کسری قطعی · {numbers.format(row.uncertainItems)} قلم نامشخص</p>
                  {row.reasons.length>0 && <ul className="erp-assistant-reasons">{row.reasons.map(reason=><li key={reason.code}>{reason.label}</li>)}</ul>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {data.truncated && <p className="erp-assistant-meta">برای همهٔ ردیف‌ها صفحهٔ منبع را باز کنید.</p>}
      <footer className="erp-assistant-source">
        <a href={source.href}>{source.label}</a>
        <time dateTime={source.readAt}>خوانده شد {readTime.format(new Date(source.readAt))}</time>
      </footer>
    </section>
  );
}

type PanelProps = {readTool:ReadTool; endpoint?:never; historyEnabled?:never; provider?:never} |
  {endpoint:string; historyEnabled?:boolean; provider?:AssistantProviderIdentity; readTool?:never};

export default function ErpAssistantPanel({readTool,endpoint,historyEnabled=false,provider}: PanelProps) {
  const id=useId();
  const launcher=useRef<HTMLButtonElement>(null);
  const restoreLauncherFocus=useRef(false);
  const panel=useRef<HTMLElement>(null);
  const firstField=useRef<HTMLInputElement>(null);
  const active=useRef<AbortController|null>(null);
  const [open,setOpen]=useState(false);
  const [question,setQuestion]=useState<Question>('injection_weekly_holds');
  const [searchBy,setSearchBy]=useState<'planCode'|'month'>('planCode');
  const [weekDate,setWeekDate]=useState('');
  const [weeklyMonth,setWeeklyMonth]=useState('');
  const [planCode,setPlanCode]=useState('');
  const [planMonth,setPlanMonth]=useState('');
  const [state,setState]=useState<State|null>(null);
  const loading=state?.status==='loading';

  useEffect(()=>()=>active.current?.abort(),[]);
  useEffect(()=>{
    if(open)firstField.current?.focus();
  },[open,question,searchBy]);

  useLayoutEffect(()=>{
    if(open||!restoreLauncherFocus.current)return;
    restoreLauncherFocus.current=false;
    launcher.current?.focus({preventScroll:true});
  },[open]);

  useEffect(()=>{
    const element=panel.current;
    if(!open||!element)return;
    const mobile=window.matchMedia('(max-width: 760px)');
    const navigation=element.closest('.app-shell')?.querySelector('.mobile-nav');
    const viewport=window.visualViewport;
    function fitSheet() {
      if(!mobile.matches||!element)return;
      const navHeight=navigation?.getBoundingClientRect().height || 0;
      if(navHeight)element.style.setProperty('--erp-sheet-nav-height',navHeight+'px');
      else element.style.removeProperty('--erp-sheet-nav-height');
      // The visual viewport can shrink for the keyboard while fixed layout stays full height.
      const top=viewport?.scale===1?viewport.offsetTop:0;
      const bottom=viewport?.scale===1?Math.max(0,document.documentElement.clientHeight-viewport.height-top):0;
      element.style.setProperty('--erp-sheet-viewport-top',top+'px');
      element.style.setProperty('--erp-sheet-viewport-bottom',bottom+'px');
      const input=document.activeElement;
      const editing=!!input?.matches('textarea, input:not([type="file"])')&&element.contains(input);
      element.toggleAttribute('data-erp-keyboard-open',editing&&bottom>=120);
      if(!bottom||!editing||!input)return;
      const content=element.querySelector('.erp-assistant-content');
      if(!(content instanceof HTMLElement)||!content.contains(input))return;
      const submit=input.closest('form')?.querySelector('[type="submit"]');
      const area=content.getBoundingClientRect();
      const field=input.getBoundingClientRect();
      const actions=submit?.getBoundingClientRect();
      const start=field.top-4;
      const end=actions&&actions.bottom-start+4<=area.height?actions.bottom+4:field.bottom+4;
      if(end>area.bottom)content.scrollTop+=end-area.bottom;
      else if(start<area.top)content.scrollTop-=area.top-start;
    }
    const observer=navigation?new ResizeObserver(fitSheet):undefined;
    if(navigation)observer?.observe(navigation);
    fitSheet();
    mobile.addEventListener('change',fitSheet);
    viewport?.addEventListener('resize',fitSheet);
    viewport?.addEventListener('scroll',fitSheet);
    return ()=>{
      observer?.disconnect();
      mobile.removeEventListener('change',fitSheet);
      viewport?.removeEventListener('resize',fitSheet);
      viewport?.removeEventListener('scroll',fitSheet);
    };
  },[open]);

  const resetResponse=useCallback(()=>{
    active.current?.abort();
    active.current=null;
    setState(null);
  },[]);

  const close=useCallback(()=>{
    resetResponse();
    restoreLauncherFocus.current=true;
    setOpen(false);
  },[resetResponse]);

  useEffect(()=>{
    if(!open)return;
    function handleEscape(event: KeyboardEvent) {
      if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||event.keyCode===229)return;
      const target=event.target;
      if(target instanceof HTMLElement&&target!==document.body
        &&target!==launcher.current&&!panel.current?.contains(target))return;
      event.preventDefault();
      close();
    }
    document.addEventListener('keydown',handleEscape);
    return ()=>document.removeEventListener('keydown',handleEscape);
  },[open,close]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!readTool||active.current)return;
    const call: ErpAssistantCall=question==='injection_weekly_holds'
      ? {name:question,args:weeklyMonth.trim()?{weekDate,month:weeklyMonth}:{weekDate}}
      : {name:question,args:searchBy==='planCode'?{planCode}:{month:planMonth}};
    const controller=new AbortController();
    active.current=controller;
    setState({status:'loading'});
    try {
      const result=await readTool(call,controller.signal);
      if(!controller.signal.aborted) {
        setState(result.ok?{status:'answer',answer:result}:{status:'error',message:result.error.message});
      }
    } catch {
      if(!controller.signal.aborted)setState({status:'error',message:'ارتباط با سامانه برقرار نشد. دوباره تلاش کنید.'});
    } finally {
      if(active.current===controller)active.current=null;
    }
  }

  return (
    <div dir="rtl" className="erp-assistant">
      <button
        type="button" ref={launcher} className="bpa-button bpa-button-primary erp-assistant-launcher"
        aria-controls={id} aria-expanded={open} onClick={()=>open?close():setOpen(true)}
      ><ErpAssistantIcon name="sparkles" /><span>دستیار <bdi dir="ltr">ERP</bdi></span></button>
      {open && (
        <section ref={panel} id={id} className="erp-assistant-panel" role="dialog" aria-labelledby={id+'-title'}>
          <header className="erp-assistant-header">
            <div className="erp-assistant-heading">
              <span className="erp-assistant-symbol"><ErpAssistantIcon name="sparkles" /></span>
              <div><h2 id={id+'-title'}>دستیار <bdi dir="ltr">ERP</bdi></h2>
                {provider && <p className="erp-assistant-meta">سرویس پاسخ <bdi dir="ltr">{assistantProviderLabels[provider]}</bdi></p>}
              </div>
            </div>
            <div className="erp-assistant-header-actions">
              {endpoint && <ErpAssistantAliases endpoint={endpoint} />}
              <button type="button" className="bpa-button erp-assistant-icon-button erp-assistant-close" aria-label="بستن دستیار" title="بستن دستیار" onClick={close}>
                <ErpAssistantIcon name="close" />
              </button>
            </div>
          </header>
          <div className="erp-assistant-content">
            {endpoint ? <ErpAssistantConversation endpoint={endpoint} historyEnabled={historyEnabled} /> : <>
            <div className="erp-assistant-questions" role="group" aria-label="نوع پرسش">
              <button type="button" className="bpa-button" aria-pressed={question==='injection_weekly_holds'}
                onClick={()=>{if(question!=='injection_weekly_holds'){resetResponse();setQuestion('injection_weekly_holds');}}}>علت توقف تزریق</button>
              <button type="button" className="bpa-button" aria-pressed={question==='monthly_production_shortages'}
                onClick={()=>{if(question!=='monthly_production_shortages'){resetResponse();setQuestion('monthly_production_shortages');}}}>کسری برنامهٔ تولید</button>
            </div>
            <form className="erp-assistant-form" onSubmit={submit}>
              {question==='injection_weekly_holds' ? (
                <>
                  <label>تاریخ هفته<input ref={firstField} value={weekDate} dir="ltr" placeholder="۱۴۰۵/۰۹/۱۴"
                    required maxLength={16} onChange={event=>{setWeekDate(event.target.value);resetResponse();}} /></label>
                  <label>ماه برنامه (اختیاری)<input value={weeklyMonth} placeholder="آذر ۱۴۰۵"
                    maxLength={24} onChange={event=>{setWeeklyMonth(event.target.value);resetResponse();}} /></label>
                </>
              ) : (
                <>
                  <label>مبنای جست‌وجو<select value={searchBy} onChange={event=>{
                    resetResponse();setSearchBy(event.target.value==='month'?'month':'planCode');
                  }}>
                    <option value="planCode">کد برنامه</option>
                    <option value="month">ماه برنامه</option>
                  </select></label>
                  {searchBy==='planCode' ? (
                    <label>کد برنامه<input ref={firstField} dir="ltr" value={planCode}
                      required maxLength={64} onChange={event=>{setPlanCode(event.target.value);resetResponse();}} /></label>
                  ) : (
                    <label>ماه برنامه<input ref={firstField} value={planMonth} placeholder="۱۴۰۵/۰۹"
                      required maxLength={24} onChange={event=>{setPlanMonth(event.target.value);resetResponse();}} /></label>
                  )}
                </>
              )}
              <button type="submit" className="bpa-button bpa-button-primary" disabled={loading}>خواندن اطلاعات</button>
            </form>
            {loading && <p className="erp-assistant-status" role="status">در حال خواندن اطلاعات</p>}
            {state?.status==='error' && <p className="erp-assistant-status erp-assistant-error" role="alert">{state.message}</p>}
            {state?.status==='answer' && <div aria-live="polite"><Answer answer={state.answer} /></div>}
            </>}
          </div>
        </section>
      )}
    </div>
  );
}
