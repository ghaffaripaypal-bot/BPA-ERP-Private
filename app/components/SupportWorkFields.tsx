'use client';
import {NumericInput} from './NumericInput';
import {useId} from 'react';

export type SupportWork = {partName:string;quantity:number;size:string;productName:string};
export const emptySupportWork = ():SupportWork => ({partName:'',quantity:0,size:'',productName:''});
export function SupportWorkFields({value,onChange,products,partNames=[],required=false}:{value:SupportWork;onChange:(value:SupportWork)=>void;products:Array<{name:string}>;partNames?:string[];required?:boolean}) {
 const id=useId(),complete=required||Boolean(value.partName||value.quantity||value.size||value.productName);
 return <section className="panel"><h3>قطعهٔ فعالیت جانبی</h3><p className="form-hint">نام قطعه، تعداد انجام‌شده و سایز ثبت می‌شود؛ این آمار موجودی جدید تولید نمی‌کند.{!required?' تکمیل این بخش اختیاری است.':''}</p><div className="fields two">
 <label>نام قطعه<input name="supportPartName" list={id+'-parts'} maxLength={200} required={complete} value={value.partName} onChange={e=>onChange({...value,partName:e.target.value})}/><datalist id={id+'-parts'}>{[...new Set(partNames)].filter(Boolean).map(p=><option key={p} value={p}/>)}</datalist></label>
 <label>تعداد قطعه<NumericInput name="supportQuantity" type="number" min="1" step="1" required={complete} value={value.quantity||''} onChange={e=>onChange({...value,quantity:Number(e.target.value)})}/></label>
 <label>سایز قطعه<input name="supportSize" list={id+'-sizes'} required={complete} maxLength={80} placeholder="مثلاً ۱۰، XL یا ندارد" value={value.size} onChange={e=>onChange({...value,size:e.target.value})}/><datalist id={id+'-sizes'}>{['5','10','12','M','L','XL','ندارد'].map(s=><option key={s} value={s}/>)}</datalist></label>
 <label>محصول مرتبط (اختیاری)<select name="supportProductName" value={value.productName} onChange={e=>onChange({...value,productName:e.target.value})}><option value="">انتخاب محصول</option>{value.productName&&!products.some(p=>p.name===value.productName)&&<option>{value.productName}</option>}{products.map(p=><option key={p.name}>{p.name}</option>)}</select></label>
 </div></section>;
}
