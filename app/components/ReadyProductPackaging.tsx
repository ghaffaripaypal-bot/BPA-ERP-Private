'use client';
import{useEffect,useRef,useState,type ComponentType,type FormEvent}from'react';
import{readyPackingPlan,READY_PACKING_VERSION}from'../lib/ready-product-packaging-policy.mjs';
import{parseIntegerInput}from'../lib/integer-input.mjs';
import{operationFetch}from'../lib/operation-request.mjs';
import{deadlineFetch}from'../lib/injection-plan-client.mjs';
import{OperationRecovery}from'./OperationRecovery';
import{SortableTable}from'./SortableTable';
import{markFormSaved}from'../lib/form-context.mjs';
import'../ready-product-packaging.css';
type Stock={id:string;itemName:string;lotNumber:string;currentQty:number;unit:string};
type Material={code:string;name:string;unit:string;items:Stock[]};
type Product={code:string;name:string;blockers:string[];boxSize:number;cartonBoxes:number;sources:Stock[];materials:Material[]};
type Incoming={id:string;transferNo:string;itemName:string;quantity:number;lotNumber:string;canReceive:boolean;sourceWarehouseName:string};
type History={id:string;batchNo:string;productName:string;packedQty:number;boxes:number;cartons:number;finalLot:string;packagingDate:string;status:string;createdByName:string};
type Data={products:Product[];incoming:Incoming[];history:History[];canRecord:boolean};
const empty:Data={products:[],incoming:[],history:[],canRecord:false};
const number=(n:number)=>Number(n).toLocaleString('fa-IR',{maximumFractionDigits:6});
const integer=(v:string)=>{const p=parseIntegerInput(v);return p.valid&&!p.empty?Number(p.value):NaN;};
export function ReadyProductPackaging({currentUser,DatePicker,onChanged}:{currentUser:{id:string};DatePicker:ComponentType<any>;onChanged:()=>Promise<void>}){
 const[data,setData]=useState<Data>(empty),[loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const[code,setCode]=useState(''),[quantity,setQuantity]=useState(''),[sourceId,setSourceId]=useState(''),[selected,setSelected]=useState<Record<string,string>>({}),[width,setWidth]=useState(''),[width15,setWidth15]=useState(''),[width20,setWidth20]=useState('');
 const[lot,setLot]=useState(''),[auth,setAuth]=useState(false),[transferId,setTransferId]=useState(''),[received,setReceived]=useState('');
 const lock=useRef(false),mounted=useRef(false),owner=useRef(currentUser.id),packingForm=useRef<HTMLFormElement>(null);owner.current=currentUser.id;
 const reload=async()=>{const who=currentUser.id;setLoading(true);try{const r=await deadlineFetch(fetch,20000,'دریافت اطلاعات بسته‌بندی بیش از حد طول کشید؛ دوباره تلاش کنید.')('/api/ready-product-packaging',{cache:'no-store'}),d=await r.json();if(!r.ok)throw Error(d.error||'دریافت بسته‌بندی انجام نشد.');if(mounted.current&&owner.current===who)setData(d);}catch(e){if(mounted.current&&owner.current===who)setError(e instanceof Error?e.message:'دریافت بسته‌بندی انجام نشد.');}finally{if(mounted.current&&owner.current===who)setLoading(false);}};
 useEffect(()=>{mounted.current=true;setData(empty);setCode('');setQuantity('');setSourceId('');setSelected({});setLot('');setAuth(false);setWidth('');setWidth15('');setWidth20('');setTransferId('');setReceived('');setError('');setMessage('');void reload();return()=>{mounted.current=false;};},[currentUser.id]);
 const product=data.products.find(p=>p.code===code),count=integer(quantity),transfer=data.incoming.find(t=>t.id===transferId);
 const widths=width==='15'?{width15:count,width20:0}:width==='20'?{width15:0,width20:count}:{width15:integer(width15),width20:integer(width20)};
 let plan:ReturnType<typeof readyPackingPlan>|null=null,planError='';
 if(code&&quantity)try{plan=readyPackingPlan(code,count,code==='HPB-L'?{}:widths);}catch(e){planError=e instanceof Error?e.message:'تعداد یا عرض رول معتبر نیست.';}
 const selectedSource=product?.sources.find(s=>s.id===sourceId);
 const reset=()=>{setSourceId('');setQuantity('');setSelected({});setLot('');setAuth(false);setWidth('');setWidth15('');setWidth20('');};
 async function send(payload:Record<string,unknown>,success:string,clear:()=>void){
  if(lock.current)return;lock.current=true;setBusy(true);setError('');setMessage('');const who=currentUser.id;
  try{const r=await operationFetch('/api/ready-product-packaging',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)},who),d=await r.json();if(!r.ok)throw Error(d.error||'ثبت بسته‌بندی انجام نشد.');if(!mounted.current||owner.current!==who)return;clear();setMessage(success);setBusy(false);lock.current=false;void reload();void onChanged().catch(()=>{if(mounted.current&&owner.current===who)setMessage(success+' برای تازه‌شدن فهرست، دوباره این بخش را باز کنید.');});}
  catch(e){if(mounted.current&&owner.current===who)setError(e instanceof Error?e.message:'ثبت انجام نشد؛ اطلاعات فرم حفظ شد.');}
  finally{if(mounted.current&&owner.current===who){lock.current=false;setBusy(false);}}
 }
 async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!plan||!product||product.blockers.length||!auth||!selectedSource||count>selectedSource.currentQty)return;const form=new FormData(event.currentTarget);await send({action:'create',productCode:code,ruleVersion:READY_PACKING_VERSION,sourceInventoryItemId:sourceId,packedQty:count,packagingDate:form.get('packagingDate'),finalLot:lot,authenticityLabelCount:count,materials:selected,...(code==='HPB-L'?{}:{widths}),packagingCounter:form.get('packagingCounter'),notes:form.get('notes')},'بسته‌بندی محصول آماده ثبت شد؛ تحویل به انبار نهایی از مسیر ثبت‌شده ادامه می‌یابد.',()=>{reset();packingForm.current?.reset();markFormSaved(packingForm.current);});}
 const status:Record<string,string>={pending_qc:'منتظر بررسی کیفیت و تحویل',pending_final_qc:'منتظر بررسی کیفیت و تحویل',qc_approved:'آمادهٔ دریافت انبار نهایی',received:'دریافت‌شده در انبار نهایی',qc_rejected:'مردود کنترل کیفیت'};
 return<section className="panel ready-product-packing" aria-label="بسته‌بندی هندل و فورسپس">
  <div className="panel-head"><div><h2>بسته‌بندی هندل و فورسپس</h2><p className="muted">محصول آماده را از موجودی دریافت‌شده انتخاب کنید؛ این مسیر به ثبت ماژول یا دستور مونتاژ وابسته نیست.</p></div><button type="button" className="secondary" disabled={busy||loading} onClick={()=>void reload()}>تازه‌سازی</button></div>
  {loading&&<p role="status">در حال دریافت اطلاعات بسته‌بندی…</p>}{message&&<p className="notice" role="status">{message}</p>}{error&&<p className="notice error" role="alert">{error}</p>}
  {data.canRecord&&['create','receive-ready'].map(action=><OperationRecovery key={action} endpoint="/api/ready-product-packaging" action={action} userId={currentUser.id} title={action==='create'?'نتیجهٔ بسته‌بندی قبلی':'نتیجهٔ دریافت قبلی محصول آماده'} onResolved={async r=>{if(r.status==='committed'){reset();setTransferId('');setReceived('');}await reload();}}/>)}
  {data.incoming.length>0&&<details open><summary>محصول آمادهٔ ارسال‌شده به بسته‌بندی</summary><p className="form-hint">دانش تعداد حواله را پس از شمارش تأیید می‌کند. مغایرت باید پیش از دریافت در سند تحویل تعیین تکلیف شود.</p><form className="fields two" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void send({action:'receive-ready',transferId,receivedQty:integer(received),movementDate:f.get('receiptDate')},'دریافت شمارش‌شدهٔ محصول آماده ثبت شد.',()=>{setTransferId('');setReceived('');});}}>
   <label>حوالهٔ ورودی<select disabled={busy||!data.canRecord} required value={transferId} onChange={e=>{setTransferId(e.target.value);setReceived('');}}><option value="">انتخاب حواله</option>{data.incoming.map(t=><option key={t.id} value={t.id}>{t.transferNo} · {t.itemName} · {number(t.quantity)} عدد</option>)}</select></label>
   <label>تعداد شمارش‌شده<input disabled={busy||!data.canRecord} required inputMode="numeric" value={received} onChange={e=>setReceived(e.target.value)}/></label>
   <label>تاریخ دریافت<DatePicker name="receiptDate" required disabled={busy||!data.canRecord}/></label>{transfer&&!transfer.canReceive&&<p className="notice">وضعیت این حواله هنوز اجازهٔ دریافت نمی‌دهد.</p>}
   <button type="submit" className="primary" disabled={busy||!data.canRecord||!transfer?.canReceive||integer(received)!==transfer.quantity}>ثبت دریافت محصول آماده</button>
  </form></details>}
  <form key={currentUser.id} ref={packingForm} onSubmit={submit} className="ready-packing-form"><div className="fields two">
   <label>محصول آماده<select aria-label="محصول آماده" value={code} disabled={busy} required onChange={e=>{setCode(e.target.value);reset();setError('');setMessage('');}}><option value="">انتخاب محصول</option>{data.products.map(p=><option key={p.code} value={p.code}>{p.name}</option>)}</select></label>
   <label>تعداد محصول برای بسته‌بندی<input aria-label="تعداد محصول برای بسته‌بندی" required inputMode="numeric" disabled={busy||!code} value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
   {product&&<p className="form-hint full-field">هر جعبه {number(product.boxSize)} محصول؛ هر کارتن {number(product.cartonBoxes)} جعبه. لیبل محصول، جعبه و کارتن جدا محاسبه می‌شود.</p>}
   {product?.blockers.map(text=><p className="notice warning full-field" key={text}>{text}</p>)}
   {product&&<label className="full-field">محصول و لات ورودی<select aria-label="محصول و لات ورودی" value={sourceId} required disabled={busy||!data.canRecord} onChange={e=>setSourceId(e.target.value)}><option value="">انتخاب موجودی انبار بسته‌بندی</option>{product.sources.map(s=><option key={s.id} value={s.id} disabled={s.currentQty<=0}>{s.itemName} · لات {s.lotNumber||'ثبت نشده'} · موجودی {number(s.currentQty)}</option>)}</select></label>}
   {product&&!product.sources.some(s=>s.currentQty>0)&&<p className="notice full-field">محصول آماده در انبار بسته‌بندی موجود نیست. انبار مبدأ باید حوالهٔ تحویل به بسته‌بندی را ارسال کند؛ سپس دریافت آن ثبت شود.</p>}
   {product&&code!=='HPB-L'&&<><label>عرض رول<select aria-label="عرض رول" disabled={busy} required value={width} onChange={e=>setWidth(e.target.value)}><option value="">انتخاب عرض مصرف‌شده</option><option value="15">۱۵ سانتی‌متر</option><option value="20">۲۰ سانتی‌متر</option><option value="mixed">تعداد جدا برای هر عرض</option></select></label>{width==='mixed'&&<><label>تعداد با عرض ۱۵<input aria-label="تعداد با عرض ۱۵" inputMode="numeric" required disabled={busy} value={width15} onChange={e=>setWidth15(e.target.value)}/></label><label>تعداد با عرض ۲۰<input aria-label="تعداد با عرض ۲۰" inputMode="numeric" required disabled={busy} value={width20} onChange={e=>setWidth20(e.target.value)}/></label></>}</>}
   {product&&<><label>تاریخ بسته‌بندی<DatePicker name="packagingDate" aria-label="تاریخ بسته‌بندی" required disabled={busy||!data.canRecord}/></label><label>لات نهایی<input aria-label="لات نهایی" required maxLength={120} disabled={busy||!data.canRecord} value={lot} onChange={e=>setLot(e.target.value)}/></label><label>شمارندهٔ بسته‌بندی<input name="packagingCounter" disabled={busy||!data.canRecord} maxLength={120}/></label></>}
  </div>
  {planError&&<p className="notice error" role="alert">{planError}</p>}
  {plan&&<><p className="notice">{number(plan.boxes)} جعبه و {number(plan.cartons)} کارتن؛ مصرف فقط از موجودی واقعی انبار بسته‌بندی ثبت می‌شود.</p><div className="ready-materials">{plan.lines.map(l=>{const m=product?.materials.find(m=>m.code===l.code);return<div className="ready-material" key={l.code} data-ready-material={l.code}><div><strong>{l.name}</strong><p>{number(l.quantity)} {m?.unit||l.unit}</p>{l.breakdown&&<small>محصول {number(l.breakdown.product)}، جعبه {number(l.breakdown.box)}، کارتن {number(l.breakdown.carton)}</small>}</div><label>موجودی مصرفی<select aria-label={'موجودی '+l.name} value={selected[l.code]||''} disabled={busy||!data.canRecord} required onChange={e=>setSelected({...selected,[l.code]:e.target.value})}><option value="">انتخاب کالا و لات</option>{m?.items.map(i=><option key={i.id} value={i.id} disabled={i.currentQty<l.quantity}>{i.itemName} · لات {i.lotNumber||'ثبت نشده'} · {number(i.currentQty)} {i.unit}</option>)}</select></label></div>;})}</div>
   <label className="ready-auth"><input type="checkbox" checked={auth} disabled={busy||!data.canRecord} onChange={e=>setAuth(e.target.checked)} aria-label="نصب برچسب اصالت روی همهٔ محصولات تأیید می‌شود"/>نصب برچسب اصالت روی همهٔ محصولات تأیید می‌شود</label><p className="form-hint">برچسب اصالت این دو محصول قلم انباری نیست؛ تأیید نصب آن در سابقهٔ بسته‌بندی حفظ می‌شود.</p></>}
  {product&&<label>توضیحات<textarea name="notes" disabled={busy||!data.canRecord} maxLength={1000}/></label>}
  <button className="primary" type="submit" disabled={busy||!data.canRecord||!plan||Boolean(product?.blockers.length)||!auth||!selectedSource||count>selectedSource.currentQty}>{busy?'در حال ثبت…':'ثبت بسته‌بندی محصول آماده'}</button>
  {!data.canRecord&&<p className="form-hint">این نما برای مشاهده است؛ ثبت و دریافت محصول آماده با حساب دانش انجام می‌شود.</p>}
  </form>
  {data.history.length>0&&<details open><summary>سوابق بسته‌بندی هندل و فورسپس — حداکثر ۱۰۰ ثبت آخر</summary><div className="table-wrap"><SortableTable className="mobile-card-table"><thead><tr><th>محصول</th><th>تاریخ</th><th>تعداد / جعبه / کارتن</th><th>لات نهایی</th><th>وضعیت</th></tr></thead><tbody>{data.history.map(h=><tr key={h.id}><td data-label="محصول">{h.productName}<small className="table-subline">{h.batchNo}</small></td><td data-label="تاریخ">{h.packagingDate.replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)])}</td><td data-label="تعداد / جعبه / کارتن">{number(h.packedQty)} / {number(h.boxes)} / {number(h.cartons)}</td><td data-label="لات نهایی">{h.finalLot}</td><td data-label="وضعیت">{status[h.status]||h.status}</td></tr>)}</tbody></SortableTable></div></details>}
 </section>;
}
