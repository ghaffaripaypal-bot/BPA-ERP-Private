"use client";
import {forwardRef,useEffect,useImperativeHandle,useRef,useState,type InputHTMLAttributes} from 'react';
import {canonicalNumericText,inputNumber} from '../lib/locale-format.mjs';

/** Text editing accepts Persian keyboards; the form and callbacks receive canonical numbers. */
export const NumericInput=forwardRef<HTMLInputElement,InputHTMLAttributes<HTMLInputElement>>(function NumericInput({value,defaultValue,onChange,onBlur,onFocus,min,max,step='1',name,...props},ref){
 const field=useRef<HTMLInputElement>(null);useImperativeHandle(ref,()=>field.current!,[]);
 const [draft,setDraft]=useState(String(value??defaultValue??''));
 const [focused,setFocused]=useState(false);
 useEffect(()=>{if(value!==undefined)setDraft(previous=>inputNumber(previous)===inputNumber(value)?previous:String(value??''));},[value]);
 const canonical=canonicalNumericText(draft),numeric=inputNumber(draft);
 const [whole='',fraction]=canonical?.split('.')??[];
 const display=focused||canonical===null?draft:(whole.replace(/\B(?=(\d{3})+(?!\d))/g,'٬')+(fraction===undefined?'':'٫'+fraction)).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
 const valid=canonical!==null&&(canonical===''||((min===undefined||numeric>=Number(min))&&(max===undefined||numeric<=Number(max))&&(step==='any'||!Number(step)||Math.abs((numeric-Number(min??0))/Number(step)-Math.round((numeric-Number(min??0))/Number(step)))<1e-7)));
 useEffect(()=>{field.current?.setCustomValidity(valid?'':'عدد معتبر و در محدودهٔ مجاز وارد کنید.');},[valid,draft]);
 useEffect(()=>{
  const form=field.current?.form;if(!form||!name)return;
  const normalize=(event:FormDataEvent)=>{const values=event.formData.getAll(name);event.formData.delete(name);for(const value of values)event.formData.append(name,typeof value==='string'?canonicalNumericText(value)??value:value);};
  const reset=()=>setDraft(String(value??defaultValue??''));
  form.addEventListener('reset',reset);form.addEventListener('formdata',normalize);return()=>{form.removeEventListener('formdata',normalize);form.removeEventListener('reset',reset);};
 },[name,value,defaultValue]);
 return <input {...props} ref={field} name={name} type="text" role="spinbutton" data-numeric-input="true" inputMode={step==='1'?'numeric':'decimal'} value={display} aria-invalid={!valid||undefined} aria-valuemin={min===undefined?undefined:Number(min)} aria-valuemax={max===undefined?undefined:Number(max)} aria-valuenow={Number.isFinite(numeric)&&draft!==''?numeric:undefined}
  onFocus={event=>{setDraft(display);setFocused(true);onFocus?.(event);}} onBlur={event=>{setFocused(false);onBlur?.(event);}}
  onChange={event=>{const field=event.currentTarget,raw=field.value,start=field.selectionStart,end=field.selectionEnd,direction=field.selectionDirection;setDraft(raw);const next=canonicalNumericText(raw);if(next!==null){try{field.value=next;onChange?.(event);}finally{field.value=raw;if(start!==null&&end!==null)field.setSelectionRange(start,end,direction??undefined);}}}}/>;
});
