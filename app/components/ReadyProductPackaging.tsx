/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
'use client';
import {DraftForm,useDraftState,useDraftActions} from "./FormDraft";
import{useEffect,useRef,useState,type ComponentType,type FormEvent}from'react';
import{PHYSICAL_PACKAGING_VERSION,splitPhysicalPackaging}from'../lib/physical-packaging-policy.mjs';
import{readyBomPlan,READY_BOM_VERSION}from'../lib/ready-product-packaging-policy.mjs';
import{parseIntegerInput}from'../lib/integer-input.mjs';
import{operationFetch}from'../lib/operation-request.mjs';
import{deadlineFetch}from'../lib/injection-plan-client.mjs';
import{OperationRecovery}from'./OperationRecovery';
import{SortableTable}from'./SortableTable';
import{markFormSaved}from'../lib/form-context.mjs';
import'../ready-product-packaging.css';
type Stock={id:string;catalogItemId:string;itemName:string;lotNumber:string;currentQty:number;unit:string};
type Catalog={id:string;code:string;name:string;baseUnit:string;isActive:number};
type BomLine={id:string;bomRevisionId:string;section:string;itemName:string;itemCode:string;catalogItemId:string;quantity:string;unit:string;notes:string};
type Bom={id:string;revisionNo:number;bomName:string;status:string;productCode:string;productActive:boolean;bulkCatalogItemId:string;lines:BomLine[];blockers:string[]};
type Product={code:string;name:string;blockers:string[];sources:Stock[];materials:Stock[];catalogItems:Catalog[];boms:Bom[]};
type Incoming={id:string;transferNo:string;itemName:string;quantity:number;lotNumber:string;canReceive:boolean;sourceWarehouseName:string};
type History={id:string;batchNo:string;productName:string;packedQty:number;boxes:number;cartons:number;finalLot:string;packagingDate:string;status:string;createdByName:string};
type Data={products:Product[];incoming:Incoming[];history:History[];canRecord:boolean};
const empty:Data={products:[],incoming:[],history:[],canRecord:false};
const number=(n:number)=>Number(n).toLocaleString('fa-IR',{maximumFractionDigits:6});
const integer=(v:string)=>{const p=parseIntegerInput(v);return p.valid&&!p.empty?Number(p.value):NaN;};
export function ReadyProductPackaging({currentUser,DatePicker,onChanged}:{currentUser:{id:string};DatePicker:ComponentType<any>;onChanged:()=>Promise<void>}){
 const[data,setData]=useState<Data>(empty),[loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const[code,setCode]=useDraftState("packaging:ready:create","code",''),[bomId,setBomId]=useDraftState("packaging:ready:create","bomId",''),[quantity,setQuantity]=useDraftState("packaging:ready:create","quantity",''),[sourceId,setSourceId]=useDraftState("packaging:ready:create","sourceId",''),[selected,setSelected]=useDraftState<Record<string,string>>("packaging:ready:create","materials",{});
 const[transferId,setTransferId]=useDraftState("packaging:ready:receive","transferId",''),[received,setReceived]=useDraftState("packaging:ready:receive","received",'');
 const createDraft=useDraftActions('packaging:ready:create'),receiveDraft=useDraftActions('packaging:ready:receive');
 // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
 const lock=useRef(false),mounted=useRef(false),owner=useRef(currentUser.id),packingForm=useRef<HTMLFormElement>(null);owner.current=currentUser.id;
 const reload=async()=>{const who=currentUser.id;setLoading(true);try{const r=await deadlineFetch(fetch,20000,'دریافت اطلاعات بسته‌بندی بیش از حد طول کشید؛ دوباره تلاش کنید.')('/api/ready-product-packaging',{cache:'no-store'}),d=await r.json();if(!r.ok)throw Error(d.error||'دریافت بسته‌بندی انجام نشد.');if(mounted.current&&owner.current===who)setData(d);}catch(e){if(mounted.current&&owner.current===who)setError(e instanceof Error?e.message:'دریافت بسته‌بندی انجام نشد.');}finally{if(mounted.current&&owner.current===who)setLoading(false);}};
 const reset=()=>{setSourceId('');setQuantity('');setSelected({});};
 useEffect(()=>{mounted.current=true;setData(empty);setError('');setMessage('');void reload();return()=>{mounted.current=false;};},[currentUser.id]);
 const product=data.products.find(p=>p.code===code),bom=product?.boms.find(b=>b.id===bomId),count=integer(quantity),transfer=data.incoming.find(t=>t.id===transferId);
 let plan:ReturnType<typeof readyBomPlan>|null=null,planError='';
 if(bom&&quantity)try{plan=readyBomPlan(code,count,bom,product?.catalogItems);plan={...plan,lines:splitPhysicalPackaging(plan.lines).product,cartons:0};}catch(e){planError=e instanceof Error?e.message:'BOM یا تعداد معتبر نیست.';}
 const selectedSource=product?.sources.find(s=>s.id===sourceId),blockers=[...(product?.blockers||[]),...(bom?.blockers||[])];
 const lot=selectedSource?.lotNumber||'';
 const stockRequired=new Map<string,number>();for(const line of plan?.lines||[]){const id=selected[line.id];if(id)stockRequired.set(id,(stockRequired.get(id)||0)+line.quantity);}
 const shortage=[...stockRequired].some(([id,qty])=>qty>Number(product?.materials.find(i=>i.id===id)?.currentQty||0)+1e-9);
 const incomplete=!plan||plan.lines.some(l=>!selected[l.id]);
 const canSubmit=Boolean(data.canRecord&&plan&&bom&&!blockers.length&&!shortage&&!incomplete&&selectedSource&&count<=selectedSource.currentQty);
 async function send(payload:Record<string,unknown>,success:string,clear:()=>void){
  if(lock.current)return;lock.current=true;setBusy(true);setError('');setMessage('');const who=currentUser.id;
  try{const r=await operationFetch('/api/ready-product-packaging',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)},who),d=await r.json();if(!r.ok)throw Error(d.error||'ثبت بسته‌بندی انجام نشد.');if(!mounted.current||owner.current!==who)return;clear();setMessage(success);setBusy(false);lock.current=false;void reload();void onChanged().catch(()=>{if(mounted.current&&owner.current===who)setMessage(success+' برای تازه‌شدن فهرست، دوباره این بخش را باز کنید.');});}
  catch(e){if(mounted.current&&owner.current===who)setError(e instanceof Error?e.message:'ثبت انجام نشد؛ اطلاعات فرم حفظ شد.');}
  finally{if(mounted.current&&owner.current===who){lock.current=false;setBusy(false);}}
 }
 async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!canSubmit||!bom)return;const form=new FormData(event.currentTarget);await send({action:'create',flowVersion:PHYSICAL_PACKAGING_VERSION,productCode:code,ruleVersion:READY_BOM_VERSION,bomRevisionId:bom.id,bomRevisionNo:bom.revisionNo,sourceInventoryItemId:sourceId,packedQty:count,packagingDate:form.get('packagingDate'),finalLot:lot,materials:selected,packagingCounter:form.get('packagingCounter'),notes:form.get('notes')},'بسته‌بندی محصول آماده ثبت شد؛ تحویل به انبار نهایی از مسیر ثبت‌شده ادامه می‌یابد.',()=>{createDraft.commit();reset();packingForm.current?.reset();markFormSaved(packingForm.current);});}
 const status:Record<string,string>={ready_carton:'آماده تحویل به قوام‌زاده',pending_carton:'منتظر دریافت و تکمیل کارتن',pending_qc:'منتظر بررسی کیفیت و تحویل',pending_final_qc:'منتظر بررسی کیفیت و تحویل',qc_approved:'آمادهٔ دریافت انبار نهایی',received:'دریافت‌شده در انبار نهایی',qc_rejected:'مردود کنترل کیفیت'};
 return<section className="panel ready-product-packing" aria-label="بسته‌بندی هندل و فورسپس">
  <div className="panel-head"><div><h2>بسته‌بندی هندل و فورسپس</h2><p className="muted">محصول آماده و BOM بسته‌بندی را انتخاب کنید؛ مقدار مصرف از همان نسخه محاسبه می‌شود.</p></div><button type="button" className="secondary" disabled={busy||loading} onClick={()=>void reload()}>تازه‌سازی</button></div>
  {loading&&<p role="status">در حال دریافت اطلاعات بسته‌بندی…</p>}{message&&<p className="notice" role="status">{message}</p>}{error&&<p className="notice error" role="alert">{error}</p>}
  {/* eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing */}
  {data.canRecord&&['create','receive-ready'].map(action=><OperationRecovery key={action} endpoint="/api/ready-product-packaging" action={action} userId={currentUser.id} title={action==='create'?'نتیجهٔ بسته‌بندی قبلی':'نتیجهٔ دریافت قبلی محصول آماده'} onResolved={async r=>{if(r.status==='committed'){if(action==='create'){createDraft.commit();reset();}else{receiveDraft.commit();setTransferId('');setReceived('');}}await reload();}}/>)}
  {data.incoming.length>0&&<details open><summary>محصول آمادهٔ ارسال‌شده به بسته‌بندی</summary><p className="form-hint">مسئول بسته‌بندی تعداد حواله را پس از شمارش تأیید می‌کند. مغایرت باید پیش از دریافت در سند تحویل تعیین تکلیف شود.</p><DraftForm draftId="packaging:ready:receive" className="fields two" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void send({action:'receive-ready',transferId,receivedQty:integer(received),movementDate:f.get('receiptDate')},'دریافت شمارش‌شدهٔ محصول آماده ثبت شد.',()=>{receiveDraft.commit();setTransferId('');setReceived('');});}}>
   <label>حوالهٔ ورودی<select disabled={busy||!data.canRecord} required value={transferId} onChange={e=>{setTransferId(e.target.value);setReceived('');}}><option value="">انتخاب حواله</option>{data.incoming.map(t=><option key={t.id} value={t.id}>{t.transferNo} · {t.itemName} · {number(t.quantity)} عدد</option>)}</select></label>
   <label>تعداد شمارش‌شده<input disabled={busy||!data.canRecord} required inputMode="numeric" value={received} onChange={e=>setReceived(e.target.value)}/></label><label>تاریخ دریافت<DatePicker name="receiptDate" required disabled={busy||!data.canRecord}/></label>{transfer&&!transfer.canReceive&&<p className="notice">وضعیت این حواله هنوز اجازهٔ دریافت نمی‌دهد.</p>}<button type="submit" className="primary" disabled={busy||!data.canRecord||!transfer?.canReceive||integer(received)!==transfer.quantity}>ثبت دریافت محصول آماده</button>
  </DraftForm></details>}
  <DraftForm draftId="packaging:ready:create" key={currentUser.id} ref={packingForm} onSubmit={submit} className="ready-packing-form"><div className="fields two">
   <label>محصول آماده<select aria-label="محصول آماده" value={code} disabled={busy} required onChange={e=>{setCode(e.target.value);setBomId('');reset();setError('');setMessage('');}}><option value="">انتخاب محصول</option>{data.products.map(p=><option key={p.code} value={p.code}>{p.name}</option>)}</select></label>
   <label>BOM بسته‌بندی<select aria-label="BOM بسته‌بندی" required value={bomId} disabled={busy||!product} onChange={e=>{setBomId(e.target.value);reset();setError('');}}><option value="">انتخاب نسخهٔ فعال BOM</option>{product?.boms.map(b=><option key={b.id} value={b.id}>{b.bomName||'BOM'} · نسخه {number(b.revisionNo)}</option>)}</select></label>
   <label>تعداد محصول برای بسته‌بندی<input aria-label="تعداد محصول برای بسته‌بندی" required inputMode="numeric" disabled={busy||!bom} value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
   {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- intentional full navigation to a root query view; the app history layer does not use Next router links */}
   {blockers.map((text,index)=><p className="notice warning full-field" key={index}>{text}</p>)}{product&&<p className="form-hint full-field"><a href="/?view=bom">تکمیل محصولات و BOM</a> — مقدار و نگاشت مصرف در همان نسخه تعیین می‌شود.</p>}
   {product&&<label className="full-field">محصول و لات ورودی<select aria-label="محصول و لات ورودی" value={sourceId} required disabled={busy||!data.canRecord} onChange={e=>setSourceId(e.target.value)}><option value="">انتخاب موجودی انبار بسته‌بندی</option>{product.sources.map(s=><option key={s.id} value={s.id} disabled={s.currentQty<=0}>{s.itemName} · لات {s.lotNumber||'ثبت نشده'} · موجودی {number(s.currentQty)}</option>)}</select></label>}
   {product&&!product.sources.some(s=>s.currentQty>0)&&<p className="notice full-field">محصول آماده در انبار بسته‌بندی موجود نیست. انبار مبدأ باید حوالهٔ تحویل به بسته‌بندی را ارسال کند؛ سپس دریافت آن ثبت شود.</p>}
   {product&&<><label>تاریخ بسته‌بندی<DatePicker name="packagingDate" aria-label="تاریخ بسته‌بندی" required disabled={busy||!data.canRecord}/></label><label>لات نهایی<input aria-label="لات نهایی" required maxLength={120} disabled={busy||!data.canRecord} value={lot} readOnly/></label><label>شمارندهٔ بسته‌بندی<input name="packagingCounter" disabled={busy||!data.canRecord} maxLength={120}/></label></>}
  </div>
  {planError&&<p className="notice error" role="alert">{planError}</p>}
  {plan&&<><p className="notice">مصرف بر اساس BOM نسخه {number(plan.bomRevisionNo)}؛ {number(plan.boxes)} جعبه؛ کارتن و لیبل کارتن در مرحله قوام‌زاده مصرف می‌شوند.</p><div className="ready-materials">{plan.lines.map(line=>{const items=product?.materials.filter(i=>i.catalogItemId===line.catalogItemId&&i.unit===line.unit);return<div className="ready-material" key={line.id} data-ready-material={line.code} data-bom-line={line.id}><div><strong>{line.name}</strong><p>{number(line.quantity)} {line.unit}</p><small>{line.rawLine.section} · <bdi dir="ltr">{line.code}</bdi></small></div><label>موجودی مصرفی<select aria-label={'موجودی '+line.name+' '+line.id} value={selected[line.id]||''} disabled={busy||!data.canRecord} required onChange={e=>setSelected({...selected,[line.id]:e.target.value})}><option value="">انتخاب کالا و لات</option>{items?.map(i=><option key={i.id} value={i.id} disabled={i.currentQty<line.quantity}>{i.itemName} · لات {i.lotNumber||'ثبت نشده'} · {number(i.currentQty)} {i.unit}</option>)}</select></label></div>;})}</div>
   {plan.sourceLines.length>0&&<p className="form-hint">ردیف محصول آماده در BOM با نسبت یک به یک تطبیق دارد؛ موجودی ورودی فقط یک بار مصرف می‌شود.</p>}
   {plan.nonInventoryLines.map(line=><p className="form-hint" key={line.id}>{line.name}: {number(line.quantity)} {line.unit} طبق BOM؛ غیرانباری و محفوظ در سند بسته‌بندی.</p>)}
   {shortage&&<p className="notice error" role="alert">موجودی تجمیعی ردیف‌های انتخاب‌شده کافی نیست؛ لات مصرفی را بررسی کنید.</p>}</>}
  {product&&<label>توضیحات<textarea name="notes" disabled={busy||!data.canRecord} maxLength={1000}/></label>}
  <button className="primary" type="submit" disabled={busy||!canSubmit}>{busy?'در حال ثبت…':'ثبت بسته‌بندی محصول آماده'}</button>
  {!data.canRecord&&<p className="form-hint">این نما برای مشاهده است؛ ثبت و دریافت محصول آماده به مجوز مسئولیت بسته‌بندی نیاز دارد.</p>}
  </DraftForm>
  {data.history.length>0&&<details open><summary>سوابق بسته‌بندی هندل و فورسپس — حداکثر ۱۰۰ ثبت آخر</summary><div className="table-wrap"><SortableTable className="mobile-card-table"><thead><tr><th>محصول</th><th>تاریخ</th><th>تعداد / جعبه / کارتن</th><th>لات نهایی</th><th>وضعیت</th></tr></thead><tbody>{data.history.map(h=><tr key={h.id}><td data-label="محصول">{h.productName}<small className="table-subline">{h.batchNo}</small></td><td data-label="تاریخ">{h.packagingDate.replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)])}</td><td data-label="تعداد / جعبه / کارتن">{number(h.packedQty)} / {number(h.boxes)} / {number(h.cartons)}</td><td data-label="لات نهایی">{h.finalLot}</td><td data-label="وضعیت">{status[h.status]||h.status}</td></tr>)}</tbody></SortableTable></div></details>}
 </section>;
}
