"use client";
import {createContext,useContext,useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import type {ComponentProps} from 'react';
import {DraftForm,useDraftState,useFormDraftId} from './FormDraft';
import {displayDigits} from '../lib/display-format.mjs';
import './finance-review.css';
import {financeTransactionPreview} from '../lib/finance-preview.mjs';
import {financeMoney,financeMoneyWords,FINANCE_MONEY_ERROR} from '../lib/finance-money.mjs';
type PreviewAccount={id:string;name:string;balance?:number};
type PreviewPrevious={accountId:string;debit:number;credit:number};
const AmountValidity=createContext({valid:false,setValid:(_valid:boolean)=>{},setMoney:(_money:{direction:string;amount:string})=>{},preview:financeTransactionPreview({direction:'',amount:'',account:undefined,previous:undefined})});
export function FinanceAmountForm({accounts=[],previous,independentLedger=false,draftId,...props}:ComponentProps<'form'>&{draftId:string;accounts?:PreviewAccount[];previous?:PreviewPrevious;independentLedger?:boolean}){
 const [valid,setValid]=useState(false),[money,setMoney]=useState({direction:'',amount:''}),[details,setDetails]=useState({accountId:'',counterparty:'',transactionDate:''});
 const formRef=useRef<HTMLFormElement|null>(null);
 const readDetails=()=>{if(!formRef.current)return;const data=new FormData(formRef.current);setDetails({accountId:String(data.get('accountId')||''),counterparty:String(data.get('counterparty')||''),transactionDate:String(data.get('transactionDate')||'')});};
 useEffect(readDetails,[]);
 const refresh=()=>queueMicrotask(readDetails);
 const preview=financeTransactionPreview({...money,...details,account:accounts.find(a=>a.id===details.accountId),previous,independentLedger});
 return <AmountValidity.Provider value={{valid,setValid,setMoney,preview}}><DraftForm {...props} draftId={draftId} ref={formRef} onChange={event=>{props.onChange?.(event);refresh();}} onInput={event=>{props.onInput?.(event);refresh();}} onClick={event=>{props.onClick?.(event);refresh();}}/></AmountValidity.Provider>;
}
export function FinanceAmountSubmit(props:ComponentProps<'button'>){
 const {valid,preview}=useContext(AmountValidity);
 return <button {...props} className={[props.className,preview.sign==='+'?'finance-receive':'finance-pay'].filter(Boolean).join(' ')} disabled={props.disabled||!valid}>{props.disabled?props.children:preview.submitLabel}</button>;
}
export function FinanceTransactionReview({independentLedger=false}:{independentLedger?:boolean}){
 const {preview}=useContext(AmountValidity);
 const format=(value:number)=>displayDigits(value.toLocaleString('en-US').replace(/,/g,'٬'));
 return <div className="finance-transaction-review" role="status" aria-label="خلاصه گردش پیش از ثبت" aria-live="polite">
  <strong className={preview.sign==='+'?'green-text':'red-text'}>{preview.valid?<><bdi dir="ltr">{preview.signedAmount}</bdi> ریال · {preview.directionLabel}</>:'مبلغ معتبر وارد کنید'}</strong>
  <span>حساب: {independentLedger?'دفتر مستقل تهران':preview.accountName||'انتخاب نشده'} · طرف حساب: {preview.counterparty||'—'} · تاریخ: {displayDigits(preview.transactionDate)||'—'}</span>
  <span>{independentLedger?'پرداخت تهران از مانده حساب‌ها کم نمی‌شود.':`مانده پیش‌بینی‌شده: ${preview.projectedBalance===null?'نامشخص':format(preview.projectedBalance)+' ریال'}`}</span>
  {!independentLedger&&<small>برآورد بر پایه مانده بارگذاری‌شده است؛ گردش‌های هم‌زمان ممکن است آن را تغییر دهند.</small>}
  {preview.negativeBalance&&<strong className="red-text">هشدار: مانده پیش‌بینی‌شده منفی می‌شود؛ امکان ثبت برقرار است.</strong>}
 </div>;
}
export function FinanceAmounts({debit=0,credit=0,paymentOnly=false}:{debit?:number;credit?:number;paymentOnly?:boolean}) {
 const draftId=useFormDraftId();
 const [direction,setDirection]=useDraftState(draftId,'direction',paymentOnly||credit>0?'credit':'debit');
 const [value,setValue]=useDraftState(draftId,'amount',()=>{const parsed=financeMoney(String(credit||debit||''));return parsed.valid?displayDigits(parsed.text.replace(/,/g,'٬')):'';});
 const inputRef=useRef<HTMLInputElement|null>(null),nextCaret=useRef<number|null>(null);
 useLayoutEffect(()=>{if(inputRef.current&&nextCaret.current!==null){inputRef.current.setSelectionRange(nextCaret.current,nextCaret.current);nextCaret.current=null;}},[value]);
 const {setValid,setMoney}=useContext(AmountValidity),parsed=financeMoney(value),hintId=useId();
 useEffect(()=>{setValid(parsed.valid);setMoney({direction,amount:value});},[parsed.valid,setValid,setMoney,direction,value]);
 return <div className={`finance-amounts ${direction==='debit'?'finance-receive':'finance-pay'}`}>
  <input type="hidden" name="direction" value={direction}/>
  {!paymentOnly&&<fieldset className="finance-direction"><legend>نوع گردش</legend>{[['debit','دریافت'],['credit','پرداخت']].map(([id,label])=><label key={id}><input type="radio" name="amountDirection" value={id} checked={direction===id} onChange={()=>setDirection(id)}/>{label}</label>)}</fieldset>}
  <label><span className="field-caption">{direction==='debit'?'+ مبلغ دریافت':'− مبلغ پرداخت'} (ریال) <span className="field-required" aria-hidden="true">*</span></span><input type="text" name={direction} inputMode="numeric" dir="ltr" required value={value} aria-invalid={!parsed.valid} aria-describedby={hintId} aria-label={direction==='debit'?'دریافت (ریال)':'پرداخت (ریال)'} ref={field=>{inputRef.current=field;field?.setCustomValidity(parsed.valid?'':FINANCE_MONEY_ERROR);}} onChange={event=>{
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
