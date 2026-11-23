"use client";
import {useEffect,useId,useState} from "react";
import {notificationMotifs,defaultMotif} from "../lib/notification-motifs.mjs";
import {preferenceEvent,sampleSound,selectedMotif,selectMotif,setSoundPreference,soundEnabled,soundSupported} from "../lib/personal-sound.mjs";
import "./personal-sound-preference.css";

export function PersonalSoundPreference({userId}:{userId:string}){
 const group=useId();
 const [enabled,setEnabled]=useState(false),[choice,setChoice]=useState(defaultMotif),[available,setAvailable]=useState<boolean|null>(null);
 const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{
  const sync=()=>{setAvailable(soundSupported());setEnabled(soundEnabled(userId));setChoice(selectedMotif(userId));};
  sync();setMessage("");
  const events=["storage",preferenceEvent,"bpa-notification-motif-changed"];
  events.forEach(type=>window.addEventListener(type,sync));
  return()=>events.forEach(type=>window.removeEventListener(type,sync));
 },[userId]);
 async function change(value:boolean){
  setBusy(true);setMessage("");
  try{if(!await setSoundPreference(userId,value))setMessage("مرورگر اجازهٔ پخش یا ذخیرهٔ تنظیم صدا را نداد.");}
  finally{setBusy(false);}
 }
 async function preview(id:string,name:string){
  const played=await sampleSound(id);
  setMessage(played?"پیش‌شنوایی "+name:"مرورگر اجازهٔ پخش صدا را نداد.");
 }
 return <section className="profile-audio" dir="rtl" aria-labelledby={group+"-heading"}>
  <div className="profile-audio-header">
   <div><h3 id={group+"-heading"}>صدای اعلان شخصی</h3><p>برای پیام مستقیم، منشن، وظیفه و درخواست تأیید در این مرورگر</p></div>
   <label className="profile-audio-toggle">
    <input type="checkbox" aria-label="پخش صدای اعلان شخصی" checked={enabled} disabled={busy||(!available&&!enabled)} onChange={e=>void change(e.target.checked)}/>
    <span className="profile-audio-switch" aria-hidden="true"/><span>{enabled?"روشن":"خاموش"}</span>
   </label>
  </div>
  <fieldset className="profile-audio-list"><legend>انتخاب صدای اعلان</legend>
   {notificationMotifs.map(motif=><div key={motif.id} className="profile-audio-row" data-selected={choice===motif.id}>
    <label><input type="radio" name={group} checked={choice===motif.id} disabled={!available} aria-label={motif.name} onChange={()=>{
     if(selectMotif(userId,motif.id))setMessage("صدای "+motif.name+" انتخاب شد.");else setMessage("ذخیرهٔ انتخاب صدا در این مرورگر ممکن نیست.");
    }}/><span><strong>{motif.name}</strong><small>{motif.description}</small></span></label>
    <button type="button" className="profile-audio-preview" aria-label={"پیش‌شنوایی "+motif.name} disabled={!available} onClick={()=>void preview(motif.id,motif.name)}><span aria-hidden="true" className="profile-audio-play"/>پیش‌شنوایی</button>
   </div>)}
  </fieldset>
  <p role="status" aria-live="polite" className="profile-audio-status">{available===false?"پخش صدای اعلان در این مرورگر در دسترس نیست.":message}</p>
 </section>;
}
