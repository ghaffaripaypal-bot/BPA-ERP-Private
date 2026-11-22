"use client";
import {DraftForm,useDraftState,useDraftActions} from './FormDraft';
import {approvalDescription} from '../lib/access-operations.mjs';
import {useCallback,useEffect,useState,useRef} from 'react';
import {accessSections,accessFields,emptyAccess,isProtectedAccessScope,isRoleOnlyAccessScope,resolveAccess,scopeFields} from '../lib/access-policy.mjs';
import {factoryManagerScope,factoryManagerLabel} from '../lib/jk4-access-names.mjs';
import {prepareWarehouseStockView,projectAccessDraft,updateAccessDraft} from '../lib/access-draft.mjs';

type Row={viewId:string;canView:number;canRecord:number;canEdit:number;canApprove:number;canDelete?:number;canExport?:number;canPrint?:number};
type Snapshot={rows:Row[];baseline:Row[];effective:Row[];revision:number;displayName:string;roleTitle:string;canManageProtectedGrants?:boolean};
type Item={id:string;label:string;group:string};
const labels:Record<string,string>={canView:'مشاهده',canRecord:'ثبت',canEdit:'ویرایش',canApprove:'تأیید',canDelete:'حذف',canExport:'خروجی',canPrint:'چاپ'};
export default function DetailedAccessEditor({kind,id,items,canEdit,onSaved}: {kind:'role'|'user';id:string;items:Item[];canEdit:boolean;onSaved?:()=>void|Promise<void>}) {
 const formRef=useRef<HTMLFormElement>(null);
 const draftId=`settings-access:${kind}:${id}`,draftActions=useDraftActions(draftId);
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 const [changes,setChanges]=useDraftState<Record<string,Partial<Omit<Row,'viewId'>>|null>>(draftId,'fieldChanges',{});
 const [warehouseStockPrepared,setWarehouseStockPrepared]=useState(false);
 const freshEffective=resolveAccess(snapshot?.roleTitle||'',kind==='role'?snapshot?.rows||[]:snapshot?.baseline||[],kind==='user'?snapshot?.rows||[]:[],kind==='user'?id:'') as Row[];
 const warehouseStockDraft=kind==='user'&&snapshot?prepareWarehouseStockView(freshEffective):{};
 const rows=projectAccessDraft(snapshot?.rows||[],freshEffective,warehouseStockPrepared?warehouseStockDraft:changes) as Row[];
 const dirty=warehouseStockPrepared||Object.keys(changes).length>0;
 const [loading,setLoading]=useState(false),[saving,setSaving]=useState(false);
 const [query,setQuery]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState('');
 const load=useCallback(async()=>{
  setLoading(true);setError('');setSnapshot(null);setWarehouseStockPrepared(false);
  try {const response=await fetch('/api/admin/access?'+new URLSearchParams({kind,id}),{cache:'no-store'}),data=await response.json();
   if(!response.ok)throw new Error(data.error||'دریافت دسترسی انجام نشد.');setSnapshot(data);
  }catch(e){setError(e instanceof Error?e.message:'دریافت دسترسی انجام نشد.');}finally{setLoading(false);}
 },[kind,id]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{formRef.current?.dispatchEvent(new CustomEvent(dirty?'bpa:form-unsaved':'bpa:form-saved',{bubbles:true}));},[dirty]);
 const normalize=(s:string)=>s.replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,' ').trim();
 const effective=resolveAccess(snapshot?.roleTitle||'',kind==='role'?rows:snapshot?.baseline||[],kind==='user'?rows:[],kind==='user'?id:'') as Row[];
 const catalog=[...items,{id:factoryManagerScope,label:factoryManagerLabel,group:'مدیریت'}].flatMap(item=>[{...item,parent:''},...((accessSections as Record<string,string[][]>)[item.id]||[]).map(([section,label])=>({id:item.id+':'+section,label,group:item.group,parent:item.id}))]);
 const visible=catalog.filter(item=>normalize(item.label+' '+item.group+' '+(item.parent?items.find(p=>p.id===item.parent)?.label:'' )).includes(normalize(query)));
 const groups=[...new Set(visible.map(item=>item.group))];
 const change=(viewId:string,field:string,value:boolean)=>{
  if(value&&viewId==='payroll'&&['canExport','canPrint'].includes(field)&&!window.confirm('این مجوز امکان دریافت اطلاعات حساس حقوق و پرسنل را می‌دهد. ادامه می‌دهید؟'))return;
  const actual=rows.find(row=>row.viewId===viewId)||effective.find(row=>row.viewId===viewId)||{viewId,...emptyAccess};
  const fresh=snapshot?.rows.find(row=>row.viewId===viewId)||freshEffective.find(row=>row.viewId===viewId)||{viewId,...emptyAccess};
  setChanges(all=>updateAccessDraft(all,viewId,field,value,fresh,actual));setMessage('');
 };
 const inherit=(viewId:string)=>{setChanges(all=>({...all,[viewId]:null}));setMessage('');};
 const save=async()=>{
  if(!snapshot)return;setSaving(true);setError('');setMessage('');
  try {const response=await fetch('/api/admin/access',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,id,rows,revision:snapshot.revision})}),data=await response.json();
   if(!response.ok)throw new Error(data.error||'ذخیره دسترسی انجام نشد.');draftActions.commit();setChanges({});setWarehouseStockPrepared(false);setSnapshot(data);setMessage('دسترسی‌ها ذخیره شدند و از درخواست بعدی کاربر اعمال می‌شوند.');await onSaved?.();
  }catch(e){setError(e instanceof Error?e.message:'ذخیره انجام نشد.');}finally{setSaving(false);}
 };
 return <DraftForm draftId={draftId} ref={formRef} onSubmit={e=>{e.preventDefault();void save();}} className="detailed-access" aria-label={kind==='user'?'دسترسی اختصاصی کاربر':'دسترسی تفصیلی نقش'} data-bpa-unsaved={dirty?'true':'false'} data-access-dirty={dirty?'true':'false'}>
  <h3>{kind==='user'?'دسترسی اختصاصی '+(snapshot?.displayName||'کاربر'):'دسترسی تفصیلی نقش'}</h3>
  <p className="muted">{kind==='user'?'پیش‌فرض از نقش و مسئولیت مصوب کاربر خوانده می‌شود. تغییر این جدول فقط برای همین کاربر است.':'مجوزهای اصلی و زیر‌بخش‌ها را جدا تنظیم کنید. زیر‌بخش بدون تنظیم اختصاصی، از منوی مادر پیروی می‌کند.'} بستن منوی مادر، همهٔ زیر‌بخش‌های آن را می‌بندد. مجوز تأیید خرید و مسئولیت‌های مصوب با این جدول به فرد دیگری منتقل نمی‌شوند.</p>
  <p className="notice">حذف، خروجی و چاپ مجوزهای جدا هستند و پیش‌فرض بسته‌اند. بایگانی و ابطال نیز مجوز حذف لازم دارند. خروجی و چاپ حقوق شامل داده‌های حساس است؛ فقط به نقش لازم اعطا کنید.</p>
  <p className="form-hint">«مشاهده» در کنترل کیفیت شامل انتخاب قطعه / محصول، دیدن پارامترها و جزئیات سوابق است؛ مجوز ثبت نتیجه، ویرایش قالب یا تأیید، با مشاهده فعال نمی‌شود.</p>
  <div className="access-editor-tools"><label>جست‌وجوی بخش<input type="search" data-form-context="true" value={query} onChange={e=>setQuery(e.target.value)} placeholder="نام منو یا زیر‌بخش"/></label>
   <button type="button" className="secondary" disabled={loading||saving} onClick={()=>{if(!dirty||window.confirm('تغییرات ذخیره‌نشده کنار گذاشته شوند؟')){draftActions.clear();void load();}}}>تازه‌سازی</button>
   {canEdit&&Object.keys(warehouseStockDraft).length>0&&<button type="button" className="secondary" disabled={(!warehouseStockPrepared&&dirty)||loading||saving} title="انبارهای قابل مشاهده جداگانه در بخش دسترسی انبارها تنظیم می‌شوند." onClick={()=>{
    setWarehouseStockPrepared(!warehouseStockPrepared);
    if(warehouseStockPrepared)setMessage('');
    else {setQuery('انبار');setMessage('مشاهدهٔ موجودی آماده شد. برای اعمال، دسترسی همین کاربر را ذخیره کنید.');}
   }}>{warehouseStockPrepared?'لغو آماده‌سازی مشاهدهٔ موجودی':'آماده‌کردن فقط مشاهدهٔ موجودی انبار'}</button>}
  </div>
  {loading&&<p role="status">در حال دریافت دسترسی‌ها…</p>}{error&&<p className="form-error" role="alert">{error}</p>}{message&&<p className="profile-success" role="status">{message}</p>}
  {snapshot&&!loading&&<><p className="muted">{visible.length.toLocaleString('fa-IR')} بخش · {dirty?'تغییرات ذخیره‌نشده':'ذخیره‌شده'}</p>
   {groups.map(group=><details className="access-editor-group" key={group} open={Boolean(query)||undefined}>
    <summary>{group} <small>{visible.filter(item=>item.group===group).length.toLocaleString('fa-IR')} بخش</small></summary>
    <div className="responsive-table"><table><thead><tr><th>بخش</th><th>مبنای دسترسی</th>{accessFields.map((field:string)=><th key={field} title={field==='canApprove'?'معنای تأیید کنار هر بخش مشخص است.':labels[field]}>{labels[field]}</th>)}</tr></thead><tbody>
    {visible.filter(item=>item.group===group).map(item=>{const explicit=rows.find(row=>row.viewId===item.id),actual=effective.find(row=>row.viewId===item.id)||{viewId:item.id,...emptyAccess};
      const roleOnly=kind==='user'&&isRoleOnlyAccessScope(item.id);
      const grantLocked=!canEdit||saving||warehouseStockPrepared||(isProtectedAccessScope(item.id)&&!snapshot.canManageProtectedGrants);
      const locked=grantLocked||roleOnly;
      return <tr key={item.id} className={item.parent?'access-subsection':''} data-access-scope={item.id}><td>{item.parent&&<small>{items.find(p=>p.id===item.parent)?.label} / </small>}<b title={approvalDescription(item.id)}>{item.label}</b>{explicit&&actual.canView===0&&explicit.canView!==0&&<small>بسته به مجوز مادر یا مسئولیت مصوب</small>}</td>
       <td>{explicit?<><span>{roleOnly?'محدودیت اختصاصی':'اختصاصی'}</span>{(kind==='user'||item.parent)&&<button type="button" className="secondary" disabled={grantLocked} onClick={()=>inherit(item.id)}>بازگشت به پیش‌فرض</button>}</>:<span>{roleOnly?'فقط از طریق نقش':isProtectedAccessScope(item.id)?'مجوز صریح':kind==='user'?'پیش‌فرض نقش':'از منوی مادر'}</span>}</td>
       {accessFields.map((field:string)=><td key={field}>{!scopeFields(item.id).includes(field)?<input type="checkbox" disabled checked={false} aria-label={labels[field]+' '+item.label} title="این عملیات در این بخش وجود ندارد"/>:<input type="checkbox" aria-label={labels[field]+' '+item.label} checked={Boolean((explicit||actual)[field as keyof Row])} title={field==='canApprove'?approvalDescription(item.id):labels[field]} disabled={locked||(item.id==='dashboard'&&field==='canView')} onChange={e=>change(item.id,field,e.target.checked)}/>}</td>)}</tr>;
    })}</tbody></table></div></details>)}
   {!visible.length&&<p>بخشی با این عبارت پیدا نشد.</p>}
   <div className="form-actions"><button type="button" className="primary" disabled={!canEdit||saving||!dirty} onClick={()=>void save()}>{saving?'در حال ذخیره…':kind==='user'?'ذخیره دسترسی همین کاربر':'ذخیره دسترسی نقش'}</button></div>
  </>}
 </DraftForm>;
}
