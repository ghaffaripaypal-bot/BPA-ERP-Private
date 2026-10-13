"use client";
import {useState} from 'react';
import {displayDigits} from '../lib/display-format.mjs';
import {moneyEdit} from '../lib/money-input.mjs';
export function FinanceAmounts({debit=0,credit=0,paymentOnly=false}:{debit?:number;credit?:number;paymentOnly?:boolean}) {
  const [direction,setDirection]=useState(paymentOnly||credit>0?'credit':'debit');
  const [value,setValue]=useState(() => displayDigits(moneyEdit(String(credit||debit||'')).text.replace(/,/g,'٬')));
  return <div className="finance-amounts">
    {!paymentOnly&&<fieldset className="finance-direction"><legend>نوع گردش</legend>{[['debit','دریافت'],['credit','پرداخت']].map(([id,label])=><label key={id}><input type="radio" name="amountDirection" value={id} checked={direction===id} onChange={()=>setDirection(id)}/>{label}</label>)}</fieldset>}
    <label><span className="field-caption">{direction==='debit'?'مبلغ دریافت':'مبلغ پرداخت'} (ریال) <span className="field-required" aria-hidden="true">*</span></span><input type="text" name={direction} inputMode="numeric" dir="ltr" required value={value} aria-label={direction==='debit'?'دریافت (ریال)':'پرداخت (ریال)'} onChange={event=>{
      const field=event.currentTarget,formatted=moneyEdit(field.value,field.selectionStart??field.value.length);
      field.setCustomValidity(formatted.valid?'':'عدد صحیح غیرمنفی وارد کنید.');
      setValue(formatted.valid?displayDigits(formatted.text.replace(/,/g,'٬')):field.value);
      if(formatted.valid)requestAnimationFrame(()=>{if(field.isConnected)field.setSelectionRange(formatted.caret,formatted.caret);});
    }}/></label>
    {!paymentOnly&&<input type="hidden" name={direction==='debit'?'credit':'debit'} value="0"/>}
  </div>;
}
