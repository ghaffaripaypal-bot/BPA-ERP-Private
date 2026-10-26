"use client";
import {createContext,useContext,useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import type {ComponentProps} from 'react';
import {displayDigits} from '../lib/display-format.mjs';
import {financeMoney,financeMoneyWords,FINANCE_MONEY_ERROR} from '../lib/finance-money.mjs';
const AmountValidity=createContext({valid:false,setValid:(_valid:boolean)=>{}});
export function FinanceAmountForm(props:ComponentProps<'form'>){
 const [valid,setValid]=useState(false);
 return <AmountValidity.Provider value={{valid,setValid}}><form {...props}/></AmountValidity.Provider>;
}
export function FinanceAmountSubmit(props:ComponentProps<'button'>){
 const {valid}=useContext(AmountValidity);
 return <button {...props} disabled={props.disabled||!valid}/>;
}
export function FinanceAmounts({debit=0,credit=0,paymentOnly=false}:{debit?:number;credit?:number;paymentOnly?:boolean}) {
 const [direction,setDirection]=useState(paymentOnly||credit>0?'credit':'debit');
 const [value,setValue]=useState(()=>{const parsed=financeMoney(String(credit||debit||''));return parsed.valid?displayDigits(parsed.text.replace(/,/g,'٬')):'';});
 const inputRef=useRef<HTMLInputElement|null>(null),nextCaret=useRef<number|null>(null);
 useLayoutEffect(()=>{if(inputRef.current&&nextCaret.current!==null){inputRef.current.setSelectionRange(nextCaret.current,nextCaret.current);nextCaret.current=null;}},[value]);
 const {setValid}=useContext(AmountValidity),parsed=financeMoney(value),hintId=useId();
 useEffect(()=>setValid(parsed.valid),[parsed.valid,setValid]);
 return <div className="finance-amounts">
  {!paymentOnly&&<fieldset className="finance-direction"><legend>نوع گردش</legend>{[['debit','دریافت'],['credit','پرداخت']].map(([id,label])=><label key={id}><input type="radio" name="amountDirection" value={id} checked={direction===id} onChange={()=>setDirection(id)}/>{label}</label>)}</fieldset>}
  <label><span className="field-caption">{direction==='debit'?'مبلغ دریافت':'مبلغ پرداخت'} (ریال) <span className="field-required" aria-hidden="true">*</span></span><input type="text" name={direction} inputMode="numeric" dir="ltr" required value={value} aria-invalid={!parsed.valid} aria-describedby={hintId} aria-label={direction==='debit'?'دریافت (ریال)':'پرداخت (ریال)'} ref={field=>{inputRef.current=field;field?.setCustomValidity(parsed.valid?'':FINANCE_MONEY_ERROR);}} onChange={event=>{
   const field=event.currentTarget,raw=field.value,position=field.selectionStart??raw.length,native=event.nativeEvent as InputEvent;
   const incremental=parsed.valid&&(native.inputType?.startsWith('delete')||(native.inputType==='insertText'&&native.data?.length===1));
   const result=financeMoney(incremental&&/^[0-9۰-۹٠-٩,٬]+$/.test(raw)?raw.replace(/[,٬]/g,''):raw);
   const digitsBefore=raw.slice(0,position).replace(/[^0-9۰-۹٠-٩]/g,'').length,leading=(raw.replace(/[,٬]/g,'').match(/^[0۰٠]+/)||[''])[0].length;
   const text=result.valid?displayDigits(result.text.replace(/,/g,'٬')):raw;
   if(result.valid){let caret=0,count=0;const target=Math.max(1,digitsBefore-leading);while(caret<text.length&&count<target){if(/[0-9۰-۹٠-٩]/.test(text[caret]))count++;caret++;}nextCaret.current=caret;}else nextCaret.current=null;
   if(text===value&&nextCaret.current!==null){field.value=text;field.setSelectionRange(nextCaret.current,nextCaret.current);nextCaret.current=null;}
   setValue(text);
  }}/></label>
  {parsed.valid?<p id={hintId} className="form-hint" aria-live="polite">{financeMoneyWords(parsed.value)}</p>:<p id={hintId} className="form-error" role="alert">{FINANCE_MONEY_ERROR}</p>}
  {!paymentOnly&&<input type="hidden" name={direction==='debit'?'credit':'debit'} value="0"/>}
 </div>;
}
