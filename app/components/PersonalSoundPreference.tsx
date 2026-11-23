"use client";
import {useEffect,useState} from "react";
import {preferenceEvent,sampleSound,setSoundPreference,soundEnabled,soundSupported} from "../lib/personal-sound.mjs";

export function PersonalSoundPreference({userId}:{userId:string}){
 const [enabled,setEnabled]=useState(false),[available,setAvailable]=useState(false),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{
  const sync=()=>{setAvailable(soundSupported());setEnabled(soundEnabled(userId));};
  sync();setMessage("");window.addEventListener("storage",sync);window.addEventListener(preferenceEvent,sync);
  return()=>{window.removeEventListener("storage",sync);window.removeEventListener(preferenceEvent,sync);};
 },[userId]);
 async function change(value:boolean){
  setBusy(true);setMessage("");
  try{if(!await setSoundPreference(userId,value))setMessage("مرورگر اجازهٔ پخش یا ذخیرهٔ تنظیم صدا را نداد.");}
  finally{setBusy(false);}
 }
 return <fieldset><legend>صدای اعلان در این مرورگر</legend>
  <label><input type="checkbox" checked={enabled} disabled={busy||!available} onChange={e=>void change(e.target.checked)}/>پخش صدای اعلان شخصی</label>
  <p>وقتی سایت باز است، برای پیام مستقیم، منشن، وظیفهٔ تازه و درخواست تأیید شما یک صدای کوتاه پخش می‌شود.</p>
  {enabled&&<button type="button" className="secondary" onClick={()=>void sampleSound().then(ok=>setMessage(ok?"نمونهٔ صدا پخش شد.":"مرورگر اجازهٔ پخش صدا را نداد."))}>آزمایش صدا</button>}
  <small role="status">{available?message:"پخش صدای اعلان در این مرورگر در دسترس نیست."}</small>
 </fieldset>;
}
