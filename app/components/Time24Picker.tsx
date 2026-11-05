"use client";
import {useDraftState} from './FormDraft';
import {displayDigits} from '../lib/display-format.mjs';
import {useEffect,useRef,useState} from 'react';
export function Time24Picker({name,label,value,onChange,defaultValue='',required=false,disabled=false}:{name?:string;label:string;value?:string;onChange?:(value:string)=>void;defaultValue?:string;required?:boolean;disabled?:boolean}) {
  const [internal,setInternal]=useDraftState('', `time:${name||label}`, defaultValue);
  const [resetVersion,setResetVersion]=useState(0);
  const inputRef=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    if(value!==undefined)return;
    const form=inputRef.current?.form;
    let resetTimer:ReturnType<typeof setTimeout>;
    // Native reset runs after its event; restore React's value after that step.
    const reset=()=>{clearTimeout(resetTimer);resetTimer=setTimeout(()=>{setInternal(defaultValue);setResetVersion(v=>v+1);},0);};
    form?.addEventListener('reset',reset);
    return ()=>{form?.removeEventListener('reset',reset);clearTimeout(resetTimer);};
  },[value,defaultValue]);
  const current=value ?? internal;
  const [hour='',minute='']=current.split(':');
  const change=(h:string,m:string)=>{const next=h||m?`${h}:${m}`:'';setInternal(next);onChange?.(next);};
  return <span key={resetVersion} className="time-24-input" role="group" aria-label={label} dir="ltr">
    <input ref={inputRef} type="hidden" name={name} value={hour && minute?`${hour}:${minute}`:''} disabled={disabled}/>
    <select aria-label={`ساعت ${label}`} required={required || Boolean(minute)} disabled={disabled} value={hour} onChange={e=>change(e.currentTarget.value,minute)}>
      <option value="">ساعت</option>{Array.from({length:24},(_,i)=>String(i).padStart(2,'0')).map(v=><option key={v} value={v}>{displayDigits(v)}</option>)}
    </select><span aria-hidden="true">:</span>
    <select aria-label={`دقیقه ${label}`} required={required || Boolean(hour)} disabled={disabled} value={minute} onChange={e=>change(hour,e.currentTarget.value)}>
      <option value="">دقیقه</option>{Array.from({length:60},(_,i)=>String(i).padStart(2,'0')).map(v=><option key={v} value={v}>{displayDigits(v)}</option>)}
    </select>
  </span>;
}
