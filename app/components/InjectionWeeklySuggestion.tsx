"use client";

import {useEffect, useRef, useState} from 'react';
import {todayInTehran} from '../lib/factory-integrity.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import {isValidJalaliDate, latinDigits} from '../lib/production-period.mjs';
import {deadlineFetch, injectionOperationFetch} from '../lib/injection-plan-client.mjs';
import type {PlanningScope} from '../lib/planning-workspace.mjs';
import {NumericInput} from './NumericInput';
import {OperationRecovery} from './OperationRecovery';
import {JalaliDatePicker} from './workspaces/WorkspaceShared';
import '../injection-weekly-suggestion.css';

const endpoint = '/api/injection-weekly-plans';
const warehouseLabels: Readonly<Record<string,string>> = {
  'WH-INJECTION': 'تزریق',
  'WH-CLEAN': 'کلین‌روم',
  'WH-ASSEMBLY': 'مونتاژ',
};
const coverageLabels: Readonly<Record<string,string>> = {raw:'موجودی',module:'پیش‌تولید',ready:'محصول آماده'};
const format = new Intl.NumberFormat('fa-IR', {maximumFractionDigits: 3});
const tehranWeekday = new Intl.DateTimeFormat('en-US', {weekday:'short', timeZone:'Asia/Tehran'});
const toDate = (value: string) => latinDigits(value).trim().replaceAll('-', '/');
const optionKey = ({machineCode,moldCode}: MachineMold) => JSON.stringify([machineCode,moldCode]);

type MachineMold = {machineCode: string; moldCode: string};
type Coverage = {warehouseCode: string; kind: string; quantity: number};
type SuggestionRow = MachineMold & {
  sourceOrderId: string; sourceCatalogItemId: string; orderCode: string; partName: string;
  moldName?: string; startDate: string; endDate: string; targetCount: number;
  estimatedMinutes: number; setupMinutes: number; materialKg: number; materialName: string; colorName: string;
  expectedBomRevisionId: string; expectedShortage: number; options: MachineMold[]; coverage: Coverage[];
  requiredCount: number; coveredByPlans: number; cycleSeconds: number; cavities: number; evidenceDate: string;
};
type HeldRow = {
  orderCode: string; partName: string; quantity: number; reason: string; reasonCode: string;
  coverage: Coverage[]; requiredCount: number; coveredByPlans: number;
};
type Suggestion = {
  weekStart: string; weekEnd: string; days: {date: string; availableMinutes: number}[];
  rows: SuggestionRow[]; held: HeldRow[]; revision: string;
};
type LoadResult = {query: string; data?: Suggestion; error?: string};
type Edit = MachineMold & {date: string; count: string; include: boolean};

function defaultWeek() {
  const now = new Date();
  const weekday = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(tehranWeekday.format(now));
  return todayInTehran(new Date(now.getTime() + (6 - weekday) * 86400000));
}

function initialEdit(row: SuggestionRow): Edit {
  return {machineCode:row.machineCode, moldCode:row.moldCode, date:row.startDate, count:String(row.targetCount), include:true};
}

function CoverageDetails({coverages}: {coverages: Coverage[]}) {
  if (!coverages.length) return <p className="muted">پوشش قابل استناد از انبار ثبت نشده است.</p>;
  return <ul className="injection-suggestion-coverage">
    {coverages.map(({warehouseCode,kind,quantity}, index) => (
      <li key={[warehouseCode,kind,index].join('|')}>
        {warehouseCode ? warehouseLabels[warehouseCode] || warehouseCode : 'پوشش تجمیعی کارخانه'}
        {' · '}{coverageLabels[kind] || kind}
        {' · '}{format.format(quantity)} عدد
      </li>
    ))}
  </ul>;
}

function RowBasis({row}: {row: SuggestionRow}) {
  return <details className="injection-suggestion-basis">
    <summary>پوشش انبارها و مبنای محاسبه</summary>
    <CoverageDetails coverages={row.coverage}/>
    <dl>
      <div><dt>دستور تولید</dt><dd><bdi>{row.orderCode}</bdi></dd></div>
      <div><dt>قالب</dt><dd><bdi>{row.moldCode}</bdi>{row.moldName && ' · '+row.moldName}</dd></div>
      <div><dt>نیاز باقیماندهٔ قطعه</dt><dd>{format.format(row.requiredCount)} عدد</dd></div>
      <div><dt>پوشش برنامه‌های تزریقِ موجود</dt><dd>{format.format(row.coveredByPlans)} عدد</dd></div>
      <div><dt>زمان سیکل و کویته</dt><dd>{format.format(row.cycleSeconds)} ثانیه · {format.format(row.cavities)} حفره</dd></div>
      <div><dt>تاریخ ثبت مبنای سیکل</dt><dd>{row.evidenceDate ? displayDigits(row.evidenceDate) : 'نامشخص'}</dd></div>
    </dl>
  </details>;
}

export function InjectionWeeklySuggestion({scope,userId,confirmDiscard}: {
  scope: PlanningScope;
  userId: string;
  confirmDiscard: () => Promise<boolean>;
}) {
  const [week,setWeek] = useState(defaultWeek);
  const [chosenWeek,setChosenWeek] = useState(week);
  const [refresh,setRefresh] = useState(0);
  const [snapshot,setSnapshot] = useState<LoadResult>();
  const [reviewQuery,setReviewQuery] = useState('');
  const [machineFilter,setMachineFilter] = useState('');
  const [edits,setEdits] = useState<Record<number,Edit>>({});
  const [busy,setBusy] = useState(false);
  const saving = useRef(false);
  const [error,setError] = useState('');
  const [savedIds,setSavedIds] = useState<string[]>([]);
  const params = new URLSearchParams({suggestion:week});
  if (scope.month) params.set('planningMonth',scope.month);
  if (scope.product) params.set('planningProduct',scope.product);
  const search = params.toString();
  const query = JSON.stringify([search,refresh]);
  const current = snapshot?.query === query ? snapshot : undefined;
  const suggestion = current?.data;
  const reviewing = Boolean(suggestion && reviewQuery === query);
  const dirty = reviewing && Object.keys(edits).length > 0;

  useEffect(() => {
    const controller = new AbortController();
    const receive = deadlineFetch(fetch,20000,'دریافت پیشنهاد هفتگی کامل نشد. دوباره تلاش کنید.');
    void receive(endpoint+'?'+search,{cache:'no-store', signal:controller.signal}).then(async response => {
      const data = await response.json() as Suggestion & {error?: string};
      if (!response.ok) throw Error(data.error || 'دریافت پیشنهاد هفتگی انجام نشد.');
      if (!data.revision || !Array.isArray(data.days) || !Array.isArray(data.rows) || !Array.isArray(data.held)) {
        throw Error('اطلاعات پیشنهاد هفتگی کامل نیست. دوباره تلاش کنید.');
      }
      if (!controller.signal.aborted) setSnapshot({query,data});
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setSnapshot({query,error:cause instanceof Error ? cause.message : 'دریافت پیشنهاد هفتگی انجام نشد.'});
    });
    return () => controller.abort();
  },[query,search]);

  function recalculate() {
    setReviewQuery('');
    setEdits({});
    setRefresh(previous => previous+1);
  }

  async function loadChosenWeek() {
    if (saving.current) return;
    const normalized = toDate(chosenWeek);
    if (!isValidJalaliDate(normalized)) {
      setError('یک تاریخ معتبر از هفتهٔ مورد نظر انتخاب کنید.');
      return;
    }
    if (dirty && !(await confirmDiscard())) return;
    setError('');
    setWeek(normalized);
    setMachineFilter('');
    recalculate();
  }

  async function closeReview() {
    if (saving.current || dirty && !(await confirmDiscard())) return;
    setReviewQuery('');
    setEdits({});
    setError('');
  }

  function updateLine(index: number, row: SuggestionRow, change: Partial<Edit>) {
    setEdits(previous => {
      const before = initialEdit(row);
      const next = {...(previous[index] || before),...change};
      const changed = {...previous};
      if (Object.keys(before).every(key => before[key as keyof Edit] === next[key as keyof Edit])) delete changed[index];
      else changed[index] = next;
      return changed;
    });
  }

  function saved(id: string) {
    setSavedIds(previous => previous.includes(id) ? previous : [...previous,id]);
    setError('');
    recalculate();
  }

  const rows = suggestion?.rows || [];
  const machineOptions = [...new Set(rows.map(row => row.machineCode))];
  const visibleRows = rows.filter(row => !machineOptions.includes(machineFilter) || row.machineCode === machineFilter);
  const workingDays = suggestion?.days.filter(day => day.availableMinutes > 0) || [];
  const drafts = new Map<string,{row: SuggestionRow; edit: Edit}[]>();
  const editedRows = rows.map((row,index) => ({row,edit:edits[index] || initialEdit(row)}));
  if (reviewing) for (const line of editedRows) {
    if (!line.edit.include) continue;
    const group = drafts.get(line.edit.machineCode) || [];
    group.push(line);
    drafts.set(line.edit.machineCode,group);
  }

  async function saveForMachine(machineCode: string) {
    const group = drafts.get(machineCode);
    if (saving.current || !suggestion || !reviewing || !group?.length) return;
    if (group.some(({row,edit}) => !Number.isSafeInteger(Number(edit.count)) || Number(edit.count) < 1
      || !workingDays.some(day => day.date === edit.date)
      || !row.options.some(option => optionKey(option) === optionKey(edit)))) {
      setError('برای تمام ردیف‌های این دستگاه، تعداد، روز کاری و قالب مجاز را بررسی کنید.');
      return;
    }
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const body = {
        action:'create-batch', saveDraft:true, machineCode,
        weekLabel:'پیشنهاد هفتگی تزریق '+suggestion.weekStart,
        suggestion:{weekStart:suggestion.weekStart,revision:suggestion.revision,month:scope.month,product:scope.product},
        lines:group.map(({row,edit}) => ({
          sourceOrderId:row.sourceOrderId,sourceCatalogItemId:row.sourceCatalogItemId,
          expectedBomRevisionId:row.expectedBomRevisionId,expectedShortage:row.expectedShortage,
          startDate:edit.date,endDate:edit.date,moldCode:edit.moldCode,targetCount:Number(edit.count),
          materialName:row.materialName,colorName:row.colorName,
        })),
      };
      const response = await injectionOperationFetch(endpoint,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
      },userId);
      const data = await response.json() as {documentId?: string; error?: string; code?: string};
      if (data.code === 'INJECTION_SUGGESTION_STALE') recalculate();
      if (!response.ok || !data.documentId) throw Error(data.error || 'ثبت پیش‌نویس تأیید نشد.');
      saved(data.documentId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ثبت پیش‌نویس تأیید نشد.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <section dir="rtl" className="injection-suggestion" aria-labelledby="injection-suggestion-title" aria-busy={!current || busy}>
    <div className="panel injection-suggestion-controls">
      <h2 id="injection-suggestion-title">پیشنهاد هفتگی تزریق</h2>
      <div className="injection-suggestion-filters">
        <JalaliDatePicker label="هفتهٔ پیشنهادی" value={chosenWeek} onChange={setChosenWeek} allowTextInput required/>
        {!reviewing && <label>دستگاه
          <select value={machineOptions.includes(machineFilter) ? machineFilter : ''} onChange={event=>setMachineFilter(event.target.value)}>
            <option value="">همهٔ دستگاه‌ها</option>
            {machineOptions.map(machine => <option key={machine} value={machine}>{machine}</option>)}
          </select>
        </label>}
        <button type="button" className="secondary" disabled={busy} onClick={()=>void loadChosenWeek()}>به‌روزرسانی پیشنهاد</button>
      </div>
      <p className="muted">یک روز از هفتهٔ موردنظر انتخاب کنید. ظرفیت پایهٔ هر دستگاه از شنبه تا چهارشنبه روزی ۵۴۰ دقیقه است. زمان بازکردن و نصب قالب جدا محاسبه می‌شود.</p>
    </div>

    <OperationRecovery endpoint={endpoint} userId={userId} action="create-batch" client={injectionOperationFetch}
      title="نتیجهٔ ثبت قبلی برنامهٔ تزریق" onResolved={result=>{if(result.status==='committed')saved(result.documentId);}}/>
    {savedIds.length > 0 && <div className="info-note" role="status">
      پیش‌نویس ثبت شد. برای دستگاه بعدی، ردیف‌های پیشنهاد تازه را بازبینی کنید.
      <ul>{savedIds.map(id => <li key={id}><a href={'/?view=injection-plan&injection=schedule&task='+encodeURIComponent(id)}>
        بازکردن پیش‌نویس <bdi>{id}</bdi>
      </a></li>)}</ul>
    </div>}
    {(error || current?.error) && <p className="form-error" role="alert">{error || current?.error}</p>}
    {!current && <p className="info-note" role="status">در حال محاسبهٔ پیشنهاد…</p>}

    {suggestion && <>
      <dl className="injection-suggestion-summary">
        <div><dt>هفتهٔ برنامه</dt><dd>{displayDigits(suggestion.weekStart)} تا {displayDigits(suggestion.weekEnd)}</dd></div>
        <div><dt>تعداد قطعهٔ پیشنهادی</dt><dd>{format.format(visibleRows.reduce((total,row)=>total+row.targetCount,0))} عدد</dd></div>
        <div><dt>زمان پیشنهادی با آماده‌سازی</dt><dd>{format.format(visibleRows.reduce((total,row)=>total+row.estimatedMinutes,0))} دقیقه</dd></div>
        <div><dt>ردیف در انتظار بررسی</dt><dd>{format.format(suggestion.held.length)} ردیف</dd></div>
      </dl>
      {reviewing ? <form className="panel injection-suggestion-review" aria-label="پیش‌نویس دستگاه‌ها"
          data-bpa-unsaved={dirty || busy ? 'true' : undefined} onSubmit={event=>event.preventDefault()}>
        <div className="panel-head">
          <h3>بازبینی پیش‌نویس هر دستگاه</h3>
          <button type="button" className="secondary" disabled={busy} onClick={()=>void closeReview()}>بازگشت به پیشنهاد</button>
        </div>
        <p className="muted">تعداد، روز تزریق و دستگاه یا قالب را بازبینی کنید. پس از ذخیرهٔ هر دستگاه، پیشنهاد هفته با دادهٔ تازه محاسبه می‌شود.</p>
        {editedRows.map(({row,edit},index) => <fieldset key={index} disabled={busy}>
          <legend>{row.partName}</legend>
          <div className="injection-suggestion-filters">
            <label>دستگاه و قالب
              <select value={optionKey(edit)} disabled={!edit.include} onChange={event=>{
                const option = row.options.find(value=>optionKey(value)===event.target.value);
                if (option) updateLine(index,row,option);
              }}>
                {row.options.map(option=><option dir="ltr" key={optionKey(option)} value={optionKey(option)}>{option.machineCode} · {option.moldCode}</option>)}
              </select>
            </label>
            <label>روز تزریق
              <select value={edit.date} disabled={!edit.include} onChange={event=>updateLine(index,row,{date:event.target.value})}>
                {workingDays.map(day=><option key={day.date} value={day.date}>{displayDigits(day.date)}</option>)}
              </select>
            </label>
            <label>تعداد
              <NumericInput value={edit.count} min={1} step="1" disabled={!edit.include}
                onChange={event=>updateLine(index,row,{count:event.target.value})}/>
            </label>
          </div>
          <label className="injection-suggestion-checkbox"><input type="checkbox" checked={edit.include}
            onChange={event=>updateLine(index,row,{include:event.target.checked})}/> افزودن این ردیف به پیش‌نویس</label>
        </fieldset>)}
        <div className="form-actions">
          {[...drafts.entries()].map(([machine,lines])=><div className="injection-suggestion-save" key={machine}>
            <button type="button" className="primary" disabled={busy} onClick={()=>void saveForMachine(machine)}>
              ذخیرهٔ پیش‌نویس دستگاه <bdi dir="ltr">{machine}</bdi>
            </button>
            <small className="muted">{format.format(lines.length)} ردیف</small>
          </div>)}
        </div>
      </form> : <section className="panel injection-suggestion-results" aria-label="ردیف‌های پیشنهادی">
        <h3>ردیف‌های پیشنهادی</h3>
        {visibleRows.length ? visibleRows.map((row,index) => <article className="injection-suggestion-row" key={index}>
          <h4>{row.partName}</h4>
          <dl className="injection-suggestion-row-facts">
            <div><dt>روز و دستگاه</dt><dd>{displayDigits(row.startDate)} · <bdi dir="ltr">{row.machineCode}</bdi></dd></div>
            <div><dt>تعداد هدف</dt><dd>{format.format(row.targetCount)} عدد</dd></div>
            <div><dt>زمان برآوردی</dt><dd>{format.format(row.estimatedMinutes)} دقیقه · {format.format(row.setupMinutes)} دقیقه آماده‌سازی</dd></div>
            <div><dt>مواد برآوردی</dt><dd>{format.format(row.materialKg)} کیلوگرم · {row.materialName}</dd></div>
          </dl>
          <RowBasis row={row}/>
        </article>) : <p className="info-note">برای این هفته و فیلترها ردیف قابل زمان‌بندی پیدا نشد.</p>}
        {rows.length > 0 && <div className="form-actions"><button type="button" className="primary"
          onClick={()=>{setEdits({});setMachineFilter('');setReviewQuery(query);setError('');}}>بازبینی پیش‌نویس‌ها</button></div>}
      </section>}

      {suggestion.held.length > 0 && <section className="panel injection-suggestion-held" aria-label="در انتظار بررسی">
        <h3>در انتظار بررسی</h3>
        <ul>{suggestion.held.map((row,index) => <li key={index}>
          <div>{row.partName} · <bdi>{row.orderCode}</bdi> · {format.format(row.quantity)} عدد</div>
          <p>{row.reason}</p>
          {row.coverage.length > 0 && <details><summary>پوشش انبارها</summary><CoverageDetails coverages={row.coverage}/></details>}
        </li>)}</ul>
      </section>}
    </>}
  </section>;
}
