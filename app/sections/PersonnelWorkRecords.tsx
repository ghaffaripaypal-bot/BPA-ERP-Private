/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
'use client';
import {markFormCommitted} from '../lib/form-draft-events.mjs';
import {DraftForm,useDraftActions,useDraftState,useFormDraftOwner} from "../components/FormDraft";
import {createPortal} from 'react-dom';
import {useEffect,useRef,useState,type ComponentType,type FormEvent} from 'react';
import {HrReviewTimeActions} from '../components/HrReviewTimeActions';
import {Time24Picker} from '../components/Time24Picker';
import {PayrollTableDisclosure} from '../components/PayrollTableDisclosure';
import {SortableTable} from '../components/SortableTable';
import {deadlineFetch} from '../lib/injection-plan-client.mjs';
import {normalizeSelectSearch} from '../lib/select-search.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import {payloadHash} from '../lib/operation-payload.mjs';
import {claimPersonnelGroupDraft,finishPersonnelGroupDraft,getPersonnelGroupDraft} from '../lib/personnel-group-draft.mjs';
type WorkRow={id:string;personnelId:string;personnelName:string;workType:string;workDate:string;startTime:string;endTime:string;minutes:number;notes:string;createdByName:string;revision:string;status?:string;canReview?:boolean;canAdjustTime?:boolean;reviewClosed?:boolean;rejectionReason?:string};
type Data={missionPersonnel?:{id:string;personnelNo:string;fullName:string}[];personnel:{id:string;personnelNo:string;fullName:string}[];rows:WorkRow[];permissions:{canRecord:boolean;canEdit:boolean;canRecordMission:boolean}};
type GroupDraft={id:string;attempt:{key:string;hash:string}|null};
const empty:Data={personnel:[],rows:[],permissions:{canRecord:false,canEdit:false,canRecordMission:false}};
const newWorkDraft='personnel-work-new';
const timed=(input:RequestInfo|URL,init?:RequestInit)=>deadlineFetch(fetch,20000,'پاسخ ثبت کارکرد در ۲۰ ثانیه دریافت نشد؛ سوابق را بررسی و سپس دوباره تلاش کنید.')(input,init);
export function PersonnelWorkRecords({DatePicker,focus}:{DatePicker:ComponentType<any>;focus?:{id:string;token:number}}){
 const [data,setData]=useState<Data>(empty),[loading,setLoading]=useState(true),[error,setError]=useState(''),[query,setQuery]=useState(''),[saving,setSaving]=useState(false),[message,setMessage]=useState('');
 const [selected,setSelected]=useState<WorkRow|null>(null),[editError,setEditError]=useState('');
 const [newWorkType,setNewWorkType]=useDraftState(newWorkDraft, "newWorkType", 'overtime'),[editWorkType,setEditWorkType]=useDraftState(`personnel-work-edit:${selected?.id||"new"}`, "editWorkType", selected?.workType||'overtime');
 const [groupMode,setGroupMode]=useDraftState(newWorkDraft,'groupMode',false);
 const [groupPeople,setGroupPeople]=useDraftState<string[]>(newWorkDraft,'groupPeople',[]);
 const [groupDraftId,setGroupDraftId]=useDraftState(newWorkDraft,'groupDraftId','');
 const [sharedGroup,setSharedGroup]=useState<GroupDraft|null>(null),[groupStorageError,setGroupStorageError]=useState(false);
 const groupOwner=useFormDraftOwner();
 const groupAttempt=sharedGroup&&(!groupDraftId||groupDraftId===sharedGroup.id)?sharedGroup.attempt:null;
 const {hydrating:restoringDraft}=useDraftActions(newWorkDraft);
 const groupAvailable=newWorkType==='overtime'&&data.personnel.length>1;
 const group=groupAvailable&&groupMode;
 // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
 const key=useRef(crypto.randomUUID()),submittingWork=useRef(false),newWorkForm=useRef<HTMLFormElement>(null),editForm=useRef<HTMLFormElement>(null),busy=useRef(false);busy.current=saving;
 const load=async()=>{setLoading(true);try{const r=await timed('/api/payroll?scope=work',{cache:'no-store'}),d=await r.json();if(!r.ok)throw Error(d.error||'دریافت کارکرد انجام نشد.');setData(d);}catch(e){setError(e instanceof Error?e.message:'دریافت کارکرد انجام نشد.');}finally{setLoading(false);}};
 useEffect(()=>{void load();},[]);
 useEffect(()=>{if(focus?.id)setQuery("");},[focus?.id,focus?.token]);
 useEffect(()=>{
  if(!groupOwner||!data.permissions.canRecord)return;
  const form=newWorkForm.current;let active=true;
  const refresh=()=>{void getPersonnelGroupDraft(groupOwner).then(draft=>{if(active)setSharedGroup(draft);}).catch(()=>{if(active)setGroupStorageError(true);});};
  refresh();form?.addEventListener('bpa:form-draft-cleared',refresh);
  return()=>{active=false;form?.removeEventListener('bpa:form-draft-cleared',refresh);};
 },[groupOwner,data.permissions.canRecord]);
 useEffect(()=>{
  if(groupMode&&sharedGroup&&!groupDraftId&&!restoringDraft)setGroupDraftId(sharedGroup.id);
 },[groupMode,groupDraftId,sharedGroup,restoringDraft,setGroupDraftId]);
 useEffect(()=>{if(!selected)return;const previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;document.body.style.overflow='hidden';editForm.current?.querySelector<HTMLElement>('h2')?.focus();
  const handler=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy.current)setSelected(null);if(e.key==='Tab'){const fields=Array.from(editForm.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')||[]).filter(el=>el.getClientRects().length),first=fields[0],last=fields.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}};document.addEventListener('keydown',handler);return()=>{document.removeEventListener('keydown',handler);document.body.style.overflow=overflow;if(previous?.isConnected)previous.focus();};
 },[selected]);
 const finishWork=(form:HTMLFormElement,count?:number,workType?:string)=>{
  key.current=crypto.randomUUID();markFormCommitted(form);setGroupDraftId('');form.reset();setNewWorkType('overtime');setGroupPeople([]);setGroupMode(false);
  form.dispatchEvent(new Event('bpa:form-saved',{bubbles:true}));
  if(count===undefined)setMessage(workType==='mission'?'درخواست مأموریت ثبت شد.':'درخواست اضافه‌کاری ثبت شد.');
  else setMessage(`درخواست اضافه‌کاری ${displayDigits(String(count))} نفر ثبت شد.`);
 };
 const save=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();
  if(saving||submittingWork.current||restoringDraft||!data.permissions.canRecord)return;
  if(!group&&groupAttempt){setError('ابتدا نتیجهٔ ثبت گروهی قبلی را بررسی کنید.');return;}
  submittingWork.current=true;setSaving(true);setError('');setMessage('');
  const form=e.currentTarget,fields=Object.fromEntries(new FormData(form));
  try{
   const payload={...fields,...(group?{action:'save-work-group',personnelIds:[...groupPeople].sort()}:{action:'save-work'})};
   let requestKey=key.current,issuedDraftId='',claimId='';
   if(group){
    if(!sharedGroup)throw Error('ذخیرهٔ ایمن پیش‌نویس گروهی در مرورگر در دسترس نیست.');
    issuedDraftId=groupDraftId||sharedGroup.id;
    const hash=await payloadHash(payload);
    const claim=await claimPersonnelGroupDraft(groupOwner,issuedDraftId,hash);
    setSharedGroup(claim.draft);setGroupDraftId(issuedDraftId);
    if(claim.error)throw Error(claim.error);
    requestKey=claim.draft.attempt.key;claimId=claim.claimId;
   }
   const r=await timed('/api/payroll?scope=work',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,requestKey})}),d=await r.json();
   if(!r.ok){
    if(group&&r.status===400)setSharedGroup(await finishPersonnelGroupDraft(groupOwner,issuedDraftId,requestKey,claimId));
    throw Error(d.error||'کارکرد ثبت نشد.');
   }
   if(group&&(!Array.isArray(d?.rows)||d.groupReceipt?.status!=='committed'||d.groupReceipt.count!==groupPeople.length))throw Error('پاسخ کامل ثبت گروهی دریافت نشد؛ نتیجهٔ ثبت قبلی را بررسی کنید.');
   if(group)setSharedGroup(await finishPersonnelGroupDraft(groupOwner,issuedDraftId,requestKey));
   setData(d);finishWork(form,group?groupPeople.length:undefined,String(fields.workType));
  }catch(e){setError(e instanceof Error?e.message:'کارکرد ثبت نشد.');}
  finally{submittingWork.current=false;setSaving(false);}
 };
 const recoverGroup=async()=>{
  const form=newWorkForm.current;
  if(!groupAttempt||!sharedGroup||!form||saving||submittingWork.current)return;
  submittingWork.current=true;setSaving(true);setError('');
  try{
   const response=await timed('/api/payroll?scope=work&groupRequestKey='+encodeURIComponent(groupAttempt.key),{cache:'no-store'});
   const body=await response.json();
   if(response.status===404)throw Error('رسید ثبت قبلی هنوز پیدا نشد. همان پیش‌نویس را بدون تغییر دوباره ارسال کنید.');
   if(!response.ok)throw Error(body.error||'بررسی رسید ثبت گروهی انجام نشد.');
   const receipt=body?.groupReceipt;
   if(receipt?.status!=='committed'||!Number.isInteger(receipt.count)||receipt.count<=0)throw Error('رسید ثبت گروهی کامل نیست.');
   setSharedGroup(await finishPersonnelGroupDraft(groupOwner,sharedGroup.id,groupAttempt.key));
   finishWork(form,receipt.count);
   await load();
  }catch(e){setError(e instanceof Error?e.message:'بررسی رسید ثبت گروهی انجام نشد.');}
  finally{submittingWork.current=false;setSaving(false);}
 };
 const review=async(row:WorkRow,reject:boolean)=>{
  if(!row.canReview||saving)return;
  const reason=reject?window.prompt('دلیل رد درخواست را وارد کنید.')||'':'';
  if(reject&&reason.trim().length<1)return;
  setSaving(true);setError('');
  try{const r=await timed('/api/payroll?scope=work',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:reject?'reject-work':'approve-work',id:row.id,expectedRevision:row.revision,reason})}),d=await r.json();if(!r.ok)throw Error(d.error||'بررسی کارکرد ذخیره نشد.');setData(d);const label=row.workType==='mission'?'مأموریت':'اضافه‌کاری';setMessage(reject?'درخواست '+label+' رد شد.':row.status==='pending_manager'?label+' تأیید نهایی شد.':'درخواست برای تأیید نهایی مدیر ارسال شد.');}catch(e){setError(e instanceof Error?e.message:'بررسی کارکرد ذخیره نشد.');}finally{setSaving(false);}
 };
 const adjustTime=async(row:WorkRow,startTime:string,endTime:string)=>{
  setSaving(true);setError('');setMessage('');
  try{
   const response=await timed('/api/payroll?scope=work',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'adjust-work-time',id:row.id,expectedRevision:row.revision,startTime,endTime})});
   const body=await response.json();
   if(!response.ok)throw Error(body.error||'ساعت درخواست ذخیره نشد.');
   setData(body);setMessage('ساعت اضافه‌کاری ذخیره شد. درخواست در انتظار تأیید است.');
  }finally{setSaving(false);}
 };
 const workStatus= (status?:string)=>status==='pending_supervisor'?'در انتظار تأیید سرپرست':status==='pending_manager'?'در انتظار تأیید مدیر':status==='rejected'?'رد شده':'ثبت‌شده';
 const update=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();if(saving||!selected||!data.permissions.canEdit)return;setSaving(true);setEditError('');
  try{const r=await timed('/api/payroll?scope=work',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...Object.fromEntries(new FormData(e.currentTarget)),action:'update-work',id:selected.id,expectedRevision:selected.revision})}),d=await r.json();if(!r.ok)throw Error(d.error||'اصلاح کارکرد ذخیره نشد.');markFormCommitted(editForm.current);setData(d);setSelected(null);setMessage('کارکرد با حفظ ثبت‌کنندهٔ اصلی و سابقه اصلاح شد.');}catch(e){setEditError(e instanceof Error?e.message:'اصلاح کارکرد ذخیره نشد.');}finally{setSaving(false);}
 };
 const fields=(row?:WorkRow)=>{const workType=row?editWorkType:newWorkType,people=workType==='mission'?(data.missionPersonnel||data.personnel):data.personnel;return <><div className="fields three">{!row&&group?<fieldset className="full-field"><legend>انتخاب پرسنل برای اضافه‌کاری گروهی</legend>{people.map(p=><label key={p.id}><input type="checkbox" checked={groupPeople.includes(p.id)} onChange={e=>setGroupPeople(ids=>e.target.checked?[...ids,p.id]:ids.filter(id=>id!==p.id))}/> {p.personnelNo} · {p.fullName}</label>)}</fieldset>:<label>پرسنل<select key={(row?.id||'new')+workType} name="personnelId" required defaultValue={row?.personnelId||''}><option value="" disabled>انتخاب پرسنل</option>{row&&!people.some(p=>p.id===row.personnelId)&&<option value={row.personnelId}>{row.personnelName}</option>}{people.map(p=><option key={p.id} value={p.id}>{p.personnelNo} · {p.fullName}</option>)}</select></label>}<label>نوع کارکرد<select name="workType" value={workType} onChange={e=>row?setEditWorkType(e.target.value):setNewWorkType(e.target.value)}><option value="overtime">اضافه‌کاری</option>{data.permissions.canRecordMission&&<option value="mission">مأموریت کاری</option>}</select></label><DatePicker name="workDate" label="تاریخ کارکرد" defaultValue={row?.workDate} required allowTextInput={false} showTomorrow/><label>ساعت شروع<Time24Picker name="startTime" label="شروع کارکرد" required defaultValue={row?.startTime}/></label><label>ساعت پایان<Time24Picker name="endTime" label="پایان کارکرد" required defaultValue={row?.endTime}/></label></div><label>شرح کار<textarea aria-label="شرح کار" name="notes" required minLength={3} maxLength={1000} defaultValue={row?.notes||''}/></label></>;};
 const needle=normalizeSelectSearch(query);
 const rows=data.rows.filter(row=>!needle||normalizeSelectSearch(`${row.personnelName} ${row.workDate} ${row.notes} ${row.createdByName}`).includes(needle))
  .sort((a,b)=>Number(b.id===focus?.id)-Number(a.id===focus?.id));
 return <section className="panel"><h2>{(data.permissions.canRecordMission||data.rows.some(row=>row.workType==='mission'))?'اضافه‌کاری و مأموریت کاری':'اضافه‌کاری'}</h2><p className="form-hint">درخواست کارکرد پس از تأیید مدیر کارخانه قطعی می‌شود. درخواست خود مدیر کارخانه را میلاد زمانی بررسی می‌کند.</p>
 {loading&&<p role="status">در حال دریافت کارکرد…</p>}{!loading&&!data.permissions.canRecord&&<p>برای ثبت شخصی، حساب باید به پروندهٔ پرسنلی شما متصل باشد.</p>}
 {data.permissions.canRecord&&<DraftForm draftId={newWorkDraft} ref={newWorkForm} onSubmit={save}><fieldset disabled={saving||restoringDraft}>{groupAvailable&&<label><input type="checkbox" checked={groupMode} disabled={!sharedGroup} onChange={e=>{setGroupMode(e.target.checked);if(e.target.checked&&!groupDraftId&&sharedGroup)setGroupDraftId(sharedGroup.id);}}/> ثبت اضافه‌کاری گروهی</label>}{groupAvailable&&groupStorageError&&<p className="form-hint">ذخیرهٔ ایمن پیش‌نویس گروهی در این مرورگر در دسترس نیست.</p>}{fields()}<button type="submit" className="primary" disabled={saving||restoringDraft||(group&&(!sharedGroup||!groupPeople.length))}>{saving?'در حال ثبت…':'ثبت کارکرد'}</button>{groupAttempt&&<div><button type="button" className="secondary" onClick={()=>void recoverGroup()}>بررسی نتیجهٔ ثبت گروهی قبلی</button><p className="form-hint">پیش از پاک کردن پیش‌نویس، رسید را بررسی کنید. پاک کردن پیش‌نویس عملیات ثبت‌شده را لغو نمی‌کند.</p></div>}</fieldset></DraftForm>}
 {error&&<p role="alert" className="form-error">{error}<button type="button" onClick={()=>void load()}>دریافت دوباره</button></p>}{message&&<p role="status">{message}</p>}
 <label>جست‌وجوی کارکرد<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label><PayrollTableDisclosure key={focus?.token} label="سوابق کارکرد"><div className="table-wrap"><SortableTable className="mobile-card-table"><thead><tr><th>ردیف</th><th>پرسنل</th><th>تاریخ</th><th>نوع</th><th>ساعت</th><th>مدت</th><th>شرح</th><th>وضعیت</th><th>ثبت‌کننده</th><th>عملیات</th></tr></thead><tbody>{rows.map((r,i)=><tr key={r.id} data-workbench-record={r.id}><td data-label="ردیف">{(i+1).toLocaleString('fa-IR')}</td><td data-label="پرسنل">{r.personnelName}</td><td data-label="تاریخ">{displayDigits(r.workDate)}</td><td data-label="نوع">{r.workType==='mission'?'مأموریت':'اضافه‌کاری'}</td><td data-label="ساعت">{displayDigits(r.startTime)} تا {displayDigits(r.endTime)}</td><td data-label="مدت">{r.minutes.toLocaleString('fa-IR')} دقیقه</td><td data-label="شرح">{r.notes}</td><td data-label="وضعیت">{workStatus(r.status)}{r.rejectionReason?` · ${r.rejectionReason}`:''}</td><td data-label="ثبت‌کننده">{r.createdByName}</td><td data-label="عملیات">{r.canReview?<HrReviewTimeActions key={r.revision} startTime={r.startTime} endTime={r.endTime} disabled={saving} onSave={r.canAdjustTime?(start,end)=>adjustTime(r,start,end):undefined}><button type="button" className="primary" disabled={saving} onClick={()=>void review(r,false)}>تأیید</button><button type="button" className="secondary red-text" disabled={saving} onClick={()=>void review(r,true)}>رد</button></HrReviewTimeActions>:data.permissions.canEdit&&!r.reviewClosed?<button type="button" className="row-edit" disabled={!r.revision||saving} onClick={()=>{setEditError('');setSelected(r);}}>ویرایش کارکرد</button>:'فقط مشاهده'}</td></tr>)}</tbody></SortableTable></div></PayrollTableDisclosure>
 {selected&&createPortal(<div className="production-edit-overlay" role="dialog" aria-modal="true" aria-label="ویرایش کارکرد"><DraftForm draftId={`personnel-work-edit:${selected.id}`} key={selected.id+selected.revision} ref={editForm} className="panel production-edit-dialog" onSubmit={update}><h2 tabIndex={-1}>ویرایش کارکرد</h2><p className="form-hint">علت اصلاح همراه با مقادیر قبل و بعد، نام و زمان ویرایش‌کننده در سابقه ثبت می‌شود.</p><fieldset disabled={saving||!data.permissions.canEdit}>{fields(selected)}<label>علت اصلاح<textarea aria-label="علت اصلاح" name="reason" required minLength={5} maxLength={1000}/></label></fieldset>{editError&&<p role="alert" className="form-error">{editError}</p>}<div className="form-actions"><button className="primary" type="submit" disabled={saving||!data.permissions.canEdit}>{saving?'در حال ذخیره…':'ذخیره با سابقه'}</button><button className="secondary" type="button" disabled={saving} onClick={()=>setSelected(null)}>انصراف</button></div></DraftForm></div>,document.body)}
 </section>;
}
