"use client";
import {useEffect,useId,useRef,useState,type FormEvent,type ReactNode} from "react";
import {Time24Picker} from "./Time24Picker";

export function HrReviewTimeActions({startTime,endTime,onSave,disabled,children}:{
  startTime:string; endTime:string; onSave?:(start:string,end:string)=>Promise<void>;
  disabled:boolean; children:ReactNode;
}) {
  const [editing,setEditing]=useState(false),[error,setError]=useState("");
  const [start,setStart]=useState(startTime),[end,setEnd]=useState(endTime);
  const groupId=useId(),trigger=useRef<HTMLButtonElement>(null),saving=useRef(false);
  const form=useRef<HTMLFormElement>(null);
  useEffect(()=>{if(editing)form.current?.querySelector('select')?.focus();},[editing]);
  const close=()=>{setEditing(false);requestAnimationFrame(()=>trigger.current?.focus());};
  const save=async(event:FormEvent)=>{
    event.preventDefault();
    if(!onSave||disabled||saving.current)return;
    if(!start||!end||end<=start){setError("ساعت پایان باید بعد از ساعت شروع باشد.");return;}
    saving.current=true;
    try{await onSave(start,end);close();}
    catch(cause){setError(cause instanceof Error?cause.message:"ساعت درخواست ذخیره نشد.");}
    finally{saving.current=false;}
  };
  if(!editing||!onSave)return <div className="finance-row-actions">
    {children}
    {onSave&&<button ref={trigger} type="button" className="secondary" disabled={disabled}
      onClick={()=>{setStart(startTime);setEnd(endTime);setError("");setEditing(true);}}>اصلاح ساعت</button>}
  </div>;
  return <form ref={form} onSubmit={save} aria-label="اصلاح ساعت درخواست">
    <fieldset disabled={disabled}><legend>اصلاح ساعت پیش از تأیید</legend>
      <label>شروع <Time24Picker name={groupId+"-start"} label="شروع اصلاح‌شده" value={start} onChange={value=>{setStart(value);setError("");}} required/></label>
      <label>پایان <Time24Picker name={groupId+"-end"} label="پایان اصلاح‌شده" value={end} onChange={value=>{setEnd(value);setError("");}} required/></label>
      {error&&<p role="alert" className="form-error">{error}</p>}
      <div className="finance-row-actions">
        <button type="submit" className="primary" disabled={start===startTime&&end===endTime}>ذخیره ساعت</button>
        <button type="button" className="secondary" onClick={close}>انصراف</button>
      </div>
    </fieldset>
  </form>;
}
