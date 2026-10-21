'use client';
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {ActionButton,StatusNotice,WorkspaceCard} from './Workspace';
import '../push-preferences.css';
type Preferences={action:boolean;purchase:boolean;ncr:boolean;approval:boolean};
type Device={id:string;label:string};
type Settings={preferences:Preferences;devices:Device[];configured:boolean;publicKey:string;currentDeviceId?:string};
type PushState={settings:Settings;loading:boolean;busy:boolean;supported:boolean;permission:string;deviceId:string;error:string;message:string;enable:()=>Promise<void>;revoke:(all?:boolean)=>Promise<void>;change:(key:keyof Preferences,value:boolean)=>Promise<void>};
const defaults:Settings={preferences:{action:true,purchase:true,ncr:true,approval:true},devices:[],configured:false,publicKey:''};
const Context=createContext<PushState|null>(null);
export function PushProvider({userId,children,onOpenSettings}:{userId:string;children:ReactNode;onOpenSettings?:()=>boolean|void|Promise<boolean|void>}){
 const [settings,setSettings]=useState(defaults),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[supported,setSupported]=useState(false),[permission,setPermission]=useState('default'),[deviceId,setDeviceId]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState(''),[invite,setInvite]=useState(false);
 const active=useRef(true),inFlight=useRef(false),deviceKey=`bpa:push:device:${userId}`,offerKey=`bpa:push:offered:${userId}`;
 const post=async(payload:unknown)=>{const response=await fetch('/api/push',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),data=await response.json();if(!response.ok)throw Error(data.error||'تنظیم اعلان ذخیره نشد.');return data as Settings;};
 const rememberOffer=()=>{setInvite(false);try{localStorage.setItem(offerKey,'1');}catch{/* consent persistence optional */}};
 const openSettings=async()=>{if(onOpenSettings&&await onOpenSettings()===false)return;rememberOffer();requestAnimationFrame(()=>{const target=document.getElementById('push-settings');const section=target?.closest('details');if(section)section.open=true;target?.scrollIntoView({block:'start'});});};
 useEffect(()=>{active.current=true;const capable=isSecureContext&&'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window;setSupported(capable);if(capable)setPermission(Notification.permission);
  void fetch('/api/push',{cache:'no-store'}).then(async response=>{const data=await response.json();if(!response.ok)throw Error(data.error||'دریافت تنظیم اعلان انجام نشد.');if(!active.current)return;setSettings(data);if(capable&&data.configured){let known='',previousOwner='';try{known=localStorage.getItem(deviceKey)||'';previousOwner=localStorage.getItem('bpa:push:owner')||'';}catch{}if(previousOwner&&previousOwner!==userId){const registration=await navigator.serviceWorker.getRegistration('/');await(await registration?.pushManager.getSubscription())?.unsubscribe();known='';}if(data.devices.some((d:Device)=>d.id===known)){const registration=await navigator.serviceWorker.getRegistration('/');const subscription=await registration?.pushManager.getSubscription();if(subscription&&Notification.permission==='granted'){setDeviceId(known);await post({action:'subscribe',subscription:subscription.toJSON(),label:navigator.userAgent.includes('Edg/')?'Edge':'مرورگر'});}}
   let offered=false;try{offered=!!localStorage.getItem(offerKey);}catch{}if(!offered&&Notification.permission==='default')setInvite(true);
  }}).catch(e=>{if(active.current)setError(e instanceof Error?e.message:'دریافت تنظیم اعلان انجام نشد.');}).finally(()=>{if(active.current)setLoading(false);});
  return()=>{active.current=false;};
 },[userId]);
 const run=async(work:()=>Promise<void>)=>{if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('');setMessage('');try{await work();}catch(e){if(active.current){setError(e instanceof Error?e.message:'عملیات اعلان انجام نشد.');if(invite)setInvite(true);}}finally{inFlight.current=false;if(active.current)setBusy(false);}};
 const enable=()=>run(async()=>{
  if(!supported||!settings.configured)return;rememberOffer();
  // The native permission prompt is only reached by this explicit user action.
  const result=await Notification.requestPermission();setPermission(result);if(result!=='granted'){setMessage(result==='denied'?'اجازهٔ اعلان رد شد؛ برای فعال‌کردن، تنظیمات مرورگر را تغییر دهید.':'اعلان فعال نشد؛ انتخاب با شماست.');return;}
  const registration=await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});await navigator.serviceWorker.ready;
  const old=await registration.pushManager.getSubscription();if(old)await old.unsubscribe();
  const raw=atob(settings.publicKey.replace(/-/g,'+').replace(/_/g,'/')),key=Uint8Array.from(raw,c=>c.charCodeAt(0));
  const subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  try{const data=await post({action:'subscribe',subscription:subscription.toJSON(),label:navigator.userAgent.includes('Edg/')?'Edge':'مرورگر'});if(!active.current)return;setSettings(data);const id=data.currentDeviceId||'';setDeviceId(id);try{localStorage.setItem(deviceKey,id);localStorage.setItem('bpa:push:owner',userId);}catch{}setMessage('اعلان این دستگاه فعال شد.');}
  catch(e){await subscription.unsubscribe();throw e;}
 });
 const revoke=(all=false)=>run(async()=>{const data=await post({action:'revoke',...(all?{all:true}:{id:deviceId})});setSettings(data);const registration=await navigator.serviceWorker.getRegistration('/');const subscription=await registration?.pushManager.getSubscription();await subscription?.unsubscribe();setDeviceId('');try{localStorage.removeItem(deviceKey);}catch{}setMessage(all?'اعلان همهٔ دستگاه‌ها خاموش شد.':'اعلان این دستگاه خاموش شد.');});
 const change=(key:keyof Preferences,value:boolean)=>run(async()=>{setSettings(await post({action:'preferences',preferences:{...settings.preferences,[key]:value}}));setMessage('تنظیم نوع اعلان ذخیره شد.');});
 const value={settings,loading,busy,supported,permission,deviceId,error,message,enable,revoke,change};
 return <Context.Provider value={value}>{children}{invite&&<aside className="push-invite" role="region" aria-label="پیشنهاد اعلان"><strong>کارهای مهم را حتی با تب بسته ببینید</strong><p>می‌توانید اعلان‌های مربوط به مسئولیت خودتان را دریافت کنید. فعال‌کردن اختیاری است.</p><div className="push-actions"><ActionButton busy={busy} onClick={()=>void enable()}>فعال‌کردن اعلان</ActionButton><ActionButton tone="secondary" onClick={rememberOffer}>بعداً</ActionButton><ActionButton tone="secondary" onClick={rememberOffer}>نه، ممنون</ActionButton><ActionButton tone="secondary" onClick={()=>void openSettings()}>تنظیمات</ActionButton></div>{error&&<StatusNotice tone="error">{error}</StatusNotice>}</aside>}</Context.Provider>;
}
export function PushPreferences(){
 const state=useContext(Context);if(!state)return null;const {settings,loading,busy,supported,permission,deviceId,error,message,enable,revoke,change}=state;
 const labels:{key:keyof Preferences;label:string}[]=[{key:'action',label:'نیازمند اقدام'},{key:'purchase',label:'خرید منتظر تحویل'},{key:'ncr',label:'عدم انطباق جدید'},{key:'approval',label:'تأییدهای منتظر'}];
 return <section id="push-settings" className="push-settings"><WorkspaceCard title="اعلان‌های پس‌زمینه" description="اعلان فقط برای کارهای مربوط به دسترسی و مسئولیت خودتان ارسال می‌شود.">
  {loading?<p role="status">در حال دریافت تنظیمات اعلان…</p>:<><p>{!supported?'این مرورگر از اعلان پس‌زمینه پشتیبانی نمی‌کند.':!settings.configured?'اعلان پس‌زمینه هنوز توسط مدیر فعال نشده است.':permission==='denied'?'اجازهٔ اعلان در مرورگر بسته است؛ از تنظیمات مرورگر بازش کنید.':deviceId?'اعلان روی این دستگاه فعال است.':'فعال‌کردن اعلان اختیاری است.'}</p>
  <div className="push-actions">{deviceId?<ActionButton tone="secondary" busy={busy} onClick={()=>void revoke()}>خاموش‌کردن این دستگاه</ActionButton>:<ActionButton busy={busy} disabled={!supported||!settings.configured||permission==='denied'} onClick={()=>void enable()}>فعال‌کردن روی این دستگاه</ActionButton>}{settings.devices.length>0&&<ActionButton tone="secondary" busy={busy} onClick={()=>void revoke(true)}>خاموش‌کردن همهٔ دستگاه‌ها</ActionButton>}</div>
  <fieldset className="push-types" disabled={busy}><legend>نوع اعلان‌ها در همهٔ دستگاه‌های من</legend>{labels.map(({key,label})=><label key={key}><input type="checkbox" checked={settings.preferences[key]} onChange={event=>void change(key,event.target.checked)}/>{label}</label>)}</fieldset>
  {settings.devices.length>0&&<details><summary>دستگاه‌های فعال ({settings.devices.length.toLocaleString('fa-IR')})</summary><ul>{settings.devices.map(d=><li key={d.id}>{d.label||'مرورگر'}{d.id===deviceId?' · این دستگاه':''}</li>)}</ul></details>}
  <small>بستن اجباری مرورگر، تنظیمات باتری یا اختلال اینترنت ممکن است تحویل اعلان را متوقف کند. اعلان داخل سامانه مستقل باقی می‌ماند.</small></>}
  {message&&<StatusNotice tone="success">{message}</StatusNotice>}{error&&<StatusNotice tone="error">{error}</StatusNotice>}
 </WorkspaceCard></section>;
}
