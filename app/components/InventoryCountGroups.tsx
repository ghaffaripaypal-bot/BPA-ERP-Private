"use client";
import {useMemo,useState} from 'react';
import {SortableTable} from './SortableTable';
import {NumericInput} from './NumericInput';
import {groupInventoryCountLines,zeroInventoryCountDraft,type CountDraft} from '../lib/inventory-count-groups.mjs';
import type {InventoryCountLine} from './workspaces/WorkspaceTypes';

export function InventoryCountGroups({lines,warehouseId,draft,editable,showComparison,saving,onDraftChange,formatNumber}:{
 lines:InventoryCountLine[];warehouseId:string;draft:CountDraft;editable:boolean;showComparison:boolean;saving:boolean;
 onDraftChange:(draft:CountDraft)=>void;formatNumber:(value:number)=>string;
}){
 const groups=useMemo(()=>groupInventoryCountLines(lines,draft,warehouseId),[lines,draft,warehouseId]);
 const [expanded,setExpanded]=useState('');const detail=groups.find(g=>g.key===expanded);
 const quantity=(value:number|null)=>value===null?'ثبت نشده':formatNumber(value);
 const zero=(selected:InventoryCountLine[])=>onDraftChange(zeroInventoryCountDraft(selected,draft));
 return <div className="inventory-count-groups">
  <p>{formatNumber(groups.length)} ردیف کالای پایه · {formatNumber(lines.length)} شناسهٔ موجودی. مقدار غیرصفر از جزئیات هر رسید ثبت می‌شود؛ سهم‌بندی خودکار انجام نمی‌شود.</p>
  {editable&&<div className="form-actions no-print"><button type="button" className="secondary" disabled={saving} onClick={()=>zero(lines)}>صفرکردن همه مقادیر شمارش این سند</button><small>فقط پیش‌نویس همین سند تغییر می‌کند؛ اعمال موجودی پس از ارسال و تأیید است.</small></div>}
  <div className="responsive-table"><SortableTable aria-label="خلاصه کالاهای شمارش"><thead><tr><th>کالای پایه / کد</th><th>Lotهای رسید</th><th>واحد</th><th>موجودی سیستم</th><th>جمع شمارش واقعی</th><th>مغایرت</th><th>عملیات</th></tr></thead><tbody>
   {groups.map(g=><tr key={g.key}>
    <td><b>{g.name}</b><small className="table-subline"><bdi dir="ltr">{g.catalogCode||'بدون اتصال به کالای پایه'}</bdi></small></td>
    <td>{g.lots.map(lot=>lot||'بدون Lot').join('، ')}<small className="table-subline">{formatNumber(g.lines.length)} شناسهٔ موجودی</small></td><td>{g.unit}</td>
    <td data-sort-value={g.systemQty??''}>{showComparison?quantity(g.systemQty):'پس از ارسال'}</td>
    <td data-sort-value={g.actualQty??''}>{quantity(g.actualQty)}{g.actualQty===null&&<small className="table-subline">{formatNumber(g.counted)} از {formatNumber(g.lines.length)} ثبت شده</small>}</td>
    <td data-sort-value={g.varianceQty??''} className={Number(g.varianceQty)<0?'red-text':Number(g.varianceQty)>0?'green-text':''}>{showComparison?quantity(g.varianceQty):'—'}</td>
    <td><div className="row-actions"><button type="button" className="secondary" aria-label={'جزئیات '+(g.catalogCode||g.lines[0].inventoryItemId)} aria-expanded={expanded===g.key} onClick={()=>setExpanded(expanded===g.key?'':g.key)}>جزئیات رسیدها</button>
     {editable&&<button type="button" className="secondary" aria-label={'صفرکردن گروه '+(g.catalogCode||g.lines[0].inventoryItemId)} disabled={saving} onClick={()=>zero(g.lines)}>صفرکردن گروه</button>}</div></td>
   </tr>)}
  </tbody></SortableTable></div>
  {detail&&<section className="panel" aria-label="جزئیات شناسه‌های موجودی"><div className="panel-head"><h4>{detail.name} · <bdi dir="ltr">{detail.catalogCode||'بدون اتصال کاتالوگ'}</bdi></h4><button type="button" className="secondary no-print" onClick={()=>setExpanded('')}>بستن جزئیات</button></div>
   <p>هر سطر یک شناسهٔ واقعی است؛ Lot و سابقهٔ آن حفظ می‌شود. تغییر جمع غیرصفر با ویرایش همین سطرها انجام می‌شود.</p>
   <div className="responsive-table"><SortableTable aria-label="جزئیات رسیدهای شمارش"><thead><tr><th>نام / شناسه موجودی</th><th>Lot</th><th>واحد</th><th>موجودی سیستم</th><th>شمارش واقعی</th><th>مغایرت</th><th>توضیح ردیف</th></tr></thead><tbody>
    {detail.lines.map(line=>{const actual=draft[line.id]?.actualQty??(line.actualQty===null?'':String(line.actualQty)),variance=actual===''?null:Number(actual)-Number(line.systemQty);return <tr key={line.id}>
     <td><b>{line.itemName}</b><small className="table-subline" style={{overflowWrap:'anywhere'}}><bdi dir="ltr">{line.inventoryItemId}</bdi></small>{line.barcode&&<small>بارکد: <bdi dir="ltr">{line.barcode}</bdi></small>}</td><td>{line.lotNumber||'—'}</td><td>{line.unit}</td><td>{showComparison?formatNumber(line.systemQty):'پس از ارسال'}</td>
     <td>{editable?<NumericInput className="count-input" min="0" step="any" value={actual} disabled={saving} aria-label={`موجودی واقعی ${line.itemName}`} onChange={e=>onDraftChange({...draft,[line.id]:{actualQty:e.target.value,notes:draft[line.id]?.notes??line.notes??''}})}/>:line.actualQty===null?'ثبت نشده':formatNumber(line.actualQty)}</td>
     <td className={Number(variance)<0?'red-text':Number(variance)>0?'green-text':''}>{showComparison&&variance!==null?formatNumber(variance):'—'}</td>
     <td>{editable?<input aria-label={`توضیح ${line.inventoryItemId}`} placeholder="اختیاری" disabled={saving} value={draft[line.id]?.notes??line.notes??''} onChange={e=>onDraftChange({...draft,[line.id]:{actualQty:actual,notes:e.target.value}})}/>:line.notes||'—'}</td>
    </tr>;})}
   </tbody></SortableTable></div>
  </section>}
 </div>;
}
