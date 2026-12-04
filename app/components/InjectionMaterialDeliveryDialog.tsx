"use client";
import {DraftForm,useDraftState,useDraftActions} from "./FormDraft";
import {NumericInput} from './NumericInput';
import {formatLocalNumber} from '../lib/locale-format.mjs';
import {injectionRequestedColorGrams} from '../lib/injection-request-color.mjs';
import {InjectionMaterialRequestNotes} from './InjectionMaterialRequestNotes';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import type {InjectionMaterial} from './workspaces/WorkspaceTypes';
import {containDialogFocus} from '../lib/dialog-focus.mjs';
type DeliveryRow={id:string;requestNo:string;materialName:string;materialLot:string;materialItemId:string;requestedMaterialCatalogId?:string|null;approvedKg:number;softenerWeightGrams?:number|null;colorWeightKg:number;colorPercent:number;notes?:string|null};
type Material=Pick<InjectionMaterial,'id'|'itemName'|'lotNumber'|'unit'|'currentQty'|'isSoftener'|'catalogItemId'|'catalogUnit'|'code'>;
type Receipt={key:string;payload:{action:'deliver';id:string;materialItemId?:string;deliveredKg:string;deliveredColorGrams:string;colorItemId:string;deliveredSoftenerGrams?:string;softenerItemId?:string}};
export function InjectionMaterialDeliveryDialog({row,materials,userId,onClose,onCommitted}:{row:DeliveryRow;materials:Material[];userId:string;onClose:()=>void;onCommitted:()=>Promise<void>}){
 const slot=`bpa-injection-delivery:${userId}:${row.id}`;
 const [pending,setPending]=useState<Receipt|null>(()=>{try{const r=JSON.parse(sessionStorage.getItem(slot)||'null');return r?.key&&r?.payload?.id===row.id?r:null;}catch{return null;}});
 const [kg,setKg]=useDraftState(`injection:material-delivery:${row.id}`,"kg",pending?.payload.deliveredKg??String(row.approvedKg));
 const [grams,setGrams]=useDraftState(`injection:material-delivery:${row.id}`,"grams",pending?.payload.deliveredColorGrams??'');
 const [colorId,setColorId]=useDraftState(`injection:material-delivery:${row.id}`,"colorId",pending?.payload.colorItemId??'');
 const [softenerGrams,setSoftenerGrams]=useDraftState(`injection:material-delivery:${row.id}`,"softenerGrams",pending?.payload.deliveredSoftenerGrams??(Number(row.softenerWeightGrams)>0?'':'0'));
 const [softenerId,setSoftenerId]=useDraftState(`injection:material-delivery:${row.id}`,"softenerId",pending?.payload.softenerItemId??'');
 const [selectedMaterialId,setSelectedMaterialId]=useDraftState(`injection:material-delivery:${row.id}`,"materialItemId",pending?.payload.materialItemId??'');
 const needsMaterial=Boolean(row.requestedMaterialCatalogId&&!row.materialItemId);
 const materialId=needsMaterial?selectedMaterialId:row.materialItemId;
 const lotOptions=needsMaterial?materials.filter(m=>m.catalogItemId===row.requestedMaterialCatalogId&&m.code&&m.unit===m.catalogUnit&&m.currentQty>0&&m.lotNumber.trim()):[];
 const materialReady=!needsMaterial||lotOptions.some(m=>m.id===materialId);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');const fence=useRef(false);
 const dialogRef=useRef<HTMLElement>(null);
 useEffect(()=>{const node=dialogRef.current;if(!node)return;const release=containDialogFocus(node);const before=document.body.style.overflow;document.body.style.overflow='hidden';node.querySelector<HTMLInputElement>('input')?.focus();return()=>{release();document.body.style.overflow=before;};},[]);
 const remember=(r:Receipt|null)=>{setPending(r);try{if(r)sessionStorage.setItem(slot,JSON.stringify(r));else sessionStorage.removeItem(slot);}catch{/* Keep the same request in memory. */}};
 const draftActions=useDraftActions(`injection:material-delivery:${row.id}`);
 const requestedGrams=injectionRequestedColorGrams(row.colorWeightKg,row.colorPercent);
 async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();if(fence.current||(!pending&&!materialReady))return;fence.current=true;setBusy(true);setError('');
  const receipt=pending??{key:crypto.randomUUID(),payload:{action:'deliver' as const,id:row.id,...(needsMaterial?{materialItemId:materialId}:{}),deliveredKg:kg,deliveredColorGrams:grams,colorItemId:Number(grams)>0?colorId:'',deliveredSoftenerGrams:softenerGrams,softenerItemId:Number(softenerGrams)>0?softenerId:''}};
  remember(receipt);
  try{const response=await fetch('/api/injection-material-requests',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':receipt.key},body:JSON.stringify(receipt.payload)});const data=await response.json();
   if(!response.ok){if(response.status>=400&&response.status<500&&![408,409,429].includes(response.status))remember(null);throw Error(data.error||'ثبت تحویل انجام نشد.');}
   if(response.headers.get('Idempotency-Key')!==receipt.key||!['committed','replayed'].includes(response.headers.get('Idempotency-Status')||''))throw Error('نتیجه ثبت مشخص نیست؛ همان تحویل را دوباره بررسی کنید.');
   draftActions.commit();remember(null);await onCommitted();onClose();
  }catch(e){setError(e instanceof Error?e.message:'نتیجه ثبت مشخص نیست؛ دوباره تلاش کنید.');}finally{fence.current=false;setBusy(false);}
 }
 return <div className="action-dialog-backdrop"><section ref={dialogRef} className="action-dialog" role="dialog" aria-modal="true" aria-label="تحویل واقعی مواد و رنگ" dir="rtl">
  <h2>تحویل واقعی مواد و رنگ</h2><p>{row.requestNo} · {row.materialName} · Lot {row.materialLot||'—'}</p>
  <InjectionMaterialRequestNotes notes={row.notes}/>
  <DraftForm draftId={`injection:material-delivery:${row.id}`} onSubmit={submit} className="action-dialog-fields">
   {needsMaterial&&<label>Lot واقعی ماده<select aria-label="Lot واقعی ماده" name="materialItemId" value={materialId} required disabled={busy||!!pending||!lotOptions.length} onChange={e=>{const id=e.target.value;setSelectedMaterialId(id);if(id===colorId)setColorId('');if(id===softenerId)setSoftenerId('');}}>
    <option value="">انتخاب Lot از موجودی مواد اولیه</option>
    {lotOptions.map(m=><option key={m.id} value={m.id}>{m.code} — {m.itemName} · Lot {m.lotNumber} · {formatLocalNumber(m.currentQty)} {m.unit}</option>)}
   </select>{!lotOptions.length&&<small className="form-hint">برای این ماده هنوز Lot واقعی با موجودی مثبت در انبار مواد اولیه ثبت نشده است.</small>}</label>}
   <label>مواد تحویلی (کیلوگرم)<NumericInput name="deliveredKg" type="number" min="0.000001" max={row.approvedKg} step="any" required value={kg} disabled={busy||!!pending} onChange={e=>setKg(e.target.value)}/></label>
   <p className="form-hint">وزن رنگ درخواستی: {requestedGrams===null?'ثبت نشده':`${formatLocalNumber(requestedGrams)} گرم`}{row.colorPercent>0&&` · ${formatLocalNumber(row.colorPercent)}٪`}</p>
   <label>رنگ تحویلی (گرم)<NumericInput name="deliveredColorGrams" type="number" min="0" step="any" required value={grams} disabled={busy||!!pending} onChange={e=>{setGrams(e.target.value);if(Number(e.target.value)===0)setColorId('');}}/></label>
   <p className="form-hint">برای تحویل بدون رنگ، صفر وارد کنید.</p>
   <label>موجودی واقعی رنگ / Lot<select aria-label="موجودی واقعی رنگ / Lot" name="colorItemId" value={colorId} required={Number(grams)>0} disabled={busy||!!pending||Number(grams)===0} onChange={e=>setColorId(e.target.value)}><option value="">انتخاب ردیف موجودی رنگ</option>{materials.filter(m=>m.id!==materialId&&m.id!==softenerId&&m.currentQty>0).map(m=><option key={m.id} value={m.id}>{m.itemName} · Lot {m.lotNumber||'—'} · {formatLocalNumber(m.currentQty)} {m.unit}</option>)}</select></label>
   <label>نرم‌کننده تحویلی (گرم)<NumericInput name="deliveredSoftenerGrams" type="number" min="0" step="any" required value={softenerGrams} disabled={busy||!!pending} onChange={e=>{setSoftenerGrams(e.target.value);if(Number(e.target.value)===0)setSoftenerId('');}}/></label>
   {row.softenerWeightGrams!=null&&<p className="form-hint">نرم‌کننده درخواستی: {formatLocalNumber(row.softenerWeightGrams)} گرم</p>}
   <label>موجودی واقعی نرم‌کننده / Lot<select aria-label="موجودی واقعی نرم‌کننده / Lot" name="softenerItemId" value={softenerId} required={Number(softenerGrams)>0} disabled={busy||!!pending||!Number(softenerGrams)} onChange={e=>setSoftenerId(e.target.value)}>
    <option value="">انتخاب ردیف نرم‌کننده</option>
    {materials.filter(m=>m.isSoftener&&m.currentQty>0&&m.id!==materialId&&m.id!==colorId).map(m=><option key={m.id} value={m.id}>{m.itemName} · Lot {m.lotNumber||'—'} · {formatLocalNumber(m.currentQty)} {m.unit}</option>)}
   </select></label>
   {pending&&!busy&&<p role="status">نتیجه تحویل قبلی هنوز مشخص نیست؛ تلاش مجدد با همان مقادیر انجام می‌شود.</p>}
   {error&&<p role="alert" className="form-error">{error}</p>}
   <div className="form-actions"><button className="primary" disabled={busy||(!pending&&!materialReady)}>{busy?'در حال ثبت…':pending?'تلاش مجدد همان تحویل':'ثبت تحویل واقعی'}</button><button type="button" className="secondary" disabled={busy} onClick={onClose}>بستن</button></div>
  </DraftForm>
 </section></div>;
}
