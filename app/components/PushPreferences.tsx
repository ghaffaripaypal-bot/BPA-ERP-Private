'use client';
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {DraftForm,useDraftState,useDraftActions} from './FormDraft';
import {ActionButton,StatusNotice,WorkspaceCard} from './Workspace';
import {pushWait,requestPushSettings} from '../lib/push-client';
import '../push-preferences.css';

type Preferences={action:boolean;purchase:boolean;ncr:boolean;approval:boolean};
type Device={id:string;label:string};
type Settings={preferences:Preferences;devices:Device[];configured:boolean|null;publicKey:string;currentDeviceId?:string};
type PushState={settings:Settings;loading:boolean;busy:boolean;supported:boolean;permission:string;deviceId:string;error:string;message:string;enable:()=>Promise<void>;testDisplay:()=>Promise<void>;reload:()=>void;revoke:(all?:boolean)=>Promise<void>;change:(key:keyof Preferences,value:boolean)=>Promise<void>};
const defaults:Settings={preferences:{action:true,purchase:true,ncr:true,approval:true},devices:[],configured:null,publicKey:''};
const Context=createContext<PushState|null>(null);

export function PushProvider({userId,children,onOpenSettings}:{userId:string;children:ReactNode;onOpenSettings?:()=>boolean|void|Promise<boolean|void>}){
 const [pending,setPending]=useDraftState<Partial<Preferences>|null>('settings:push','preferences',null),draft=useDraftActions('settings:push');
 const [settings,setSettings]=useState(defaults),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[supported,setSupported]=useState(false),[permission,setPermission]=useState('default'),[deviceId,setDeviceId]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState(''),[invite,setInvite]=useState(false),[loadVersion,setLoadVersion]=useState(0);
 const active=useRef(true),inFlight=useRef(false),currentUser=useRef(userId),deviceKey=`bpa:push:device:${userId}`,offerKey=`bpa:push:offered:${userId}`;
 // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
 currentUser.current=userId;
 const current=()=>active.current&&currentUser.current===userId;
 const post=async(payload:unknown)=>{if(!current())throw Error('PUSH_CONTEXT_CHANGED');return requestPushSettings<Settings>(payload);};
 const rememberDevice=(data:Settings)=>{
  const id=data.currentDeviceId||'';if(!id||!data.devices.some(device=>device.id===id))throw Error('شناسهٔ دستگاه تأیید نشد؛ دوباره تلاش کنید.');
  setSettings(data);setDeviceId(id);try{localStorage.setItem(deviceKey,id);localStorage.setItem('bpa:push:owner',userId);}catch{/* local persistence optional */}
 };
 const rememberOffer=()=>{setInvite(false);try{localStorage.setItem(offerKey,'1');}catch{/* consent persistence optional */}};
 const openSettings=async()=>{if(onOpenSettings&&await onOpenSettings()===false)return;rememberOffer();requestAnimationFrame(()=>{const target=document.getElementById('push-settings');const section=target?.closest('details');if(section)section.open=true;target?.scrollIntoView({block:'start'});});};

 useEffect(()=>{
  active.current=true;let cancelled=false;const valid=()=>!cancelled&&current();
  inFlight.current=false;setBusy(false);setLoading(true);setSettings(defaults);setDeviceId('');setError('');setMessage('');setInvite(false);
  const capable=isSecureContext&&'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window;setSupported(capable);setPermission(capable?Notification.permission:'default');
  void (async()=>{
   const data=await requestPushSettings<Settings>();if(!valid())return;setSettings(data);
   if(!capable||!data.configured)return;
   let known='',owner='';try{known=localStorage.getItem(deviceKey)||'';owner=localStorage.getItem('bpa:push:owner')||'';}catch{ /* best-effort: failure is intentionally ignored */ }
   const registration=await pushWait(navigator.serviceWorker.getRegistration('/'));if(!valid())return;
   const subscription=registration?await pushWait(registration.pushManager.getSubscription()):null;if(!valid())return;
   // An unproven/other owner must opt in again. Never move their endpoint silently.
   if(subscription&&owner!==userId){await pushWait(subscription.unsubscribe());if(!valid())return;known='';try{localStorage.removeItem(deviceKey);localStorage.removeItem('bpa:push:owner');}catch{ /* best-effort: failure is intentionally ignored */ }}
   else if(subscription&&Notification.permission==='granted'&&data.devices.length>0&&(!known||data.devices.some(device=>device.id===known))){
    await pushWait(registration!.update());if(!valid())return;
    const recovered=await post({action:'subscribe',subscription:subscription.toJSON(),label:navigator.userAgent.includes('Edg/')?'Edge':'مرورگر'});if(!valid())return;rememberDevice(recovered);
   }
   let offered=false;try{offered=!!localStorage.getItem(offerKey);}catch{ /* best-effort: failure is intentionally ignored */ }
   if(!offered&&Notification.permission==='default')setInvite(true);
  })().catch(e=>{if(valid())setError(e instanceof Error?e.message:'دریافت تنظیم اعلان انجام نشد.');}).finally(()=>{if(valid())setLoading(false);});
  return()=>{cancelled=true;active.current=false;};
 },[userId,loadVersion]);

 const run=async(work:()=>Promise<void>)=>{
  if(inFlight.current||!current())return;inFlight.current=true;setBusy(true);setError('');setMessage('');
  try{await work();}catch(e){if(current())setError(e instanceof Error?e.message:'عملیات اعلان انجام نشد.');}
  finally{if(current()){inFlight.current=false;setBusy(false);}}
 };
 const enable=()=>run(async()=>{
  if(!supported||!settings.configured)return;rememberOffer();
  // The native permission prompt is only reached by this explicit user action.
  const result=Notification.permission==='default'?await pushWait(Notification.requestPermission()):Notification.permission;if(!current())return;
  setPermission(result);if(result!=='granted'){setMessage(result==='denied'?'اجازهٔ اعلان رد شد؛ برای فعال‌کردن، تنظیمات مرورگر را تغییر دهید.':'اعلان فعال نشد؛ انتخاب با شماست.');return;}
  const registration=await pushWait(navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'}));if(!current())return;
  await pushWait(navigator.serviceWorker.ready);if(!current())return;
  let subscription=await pushWait(registration.pushManager.getSubscription());if(!current())return;
  let owner='';try{owner=localStorage.getItem('bpa:push:owner')||'';}catch{ /* best-effort: failure is intentionally ignored */ }
  if(subscription&&owner!==userId){await pushWait(subscription.unsubscribe());subscription=null;if(!current())return;}
  const created=!subscription;
  if(!subscription){
   const raw=atob(settings.publicKey.replace(/-/g,'+').replace(/_/g,'/')),key=Uint8Array.from(raw,c=>c.charCodeAt(0));
   subscription=await pushWait(registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key}));if(!current())return;
  }
  try{const data=await post({action:'subscribe',subscription:subscription.toJSON(),label:navigator.userAgent.includes('Edg/')?'Edge':'مرورگر'});if(!current())return;rememberDevice(data);setMessage('اعلان این دستگاه فعال شد.');}
  catch(e){if(created)void pushWait(subscription.unsubscribe()).catch(()=>{});throw e;}
 });
 const testDisplay=()=>run(async()=>{
  if(!supported||Notification.permission!=='granted'||!deviceId)throw Error('ابتدا اعلان همین دستگاه را فعال کنید.');
  const registration=await pushWait(navigator.serviceWorker.getRegistration('/'));if(!current())return;
  if(!registration)throw Error('سرویس اعلان این دستگاه آماده نیست؛ دوباره فعال کنید.');
  await pushWait(registration.showNotification('سامانه کارخانه — آزمون محلی',{body:'این یک آزمون محلی نمایش اعلان روی همین دستگاه است.',dir:'rtl',lang:'fa',tag:'bpa-local-display-test',icon:'/app-icon-192.png',badge:'/app-icon-192.png',data:{url:'/?view=dashboard'}}));
  if(current())setMessage('آزمون نمایش محلی اجرا شد؛ دریافت Push از سرور هنوز تأیید نشده است.');
 });
 const revoke=(all=false)=>run(async()=>{
  const data=await post({action:'revoke',...(all?{all:true}:{id:deviceId})});if(!current())return;
  setSettings(data);setDeviceId('');try{localStorage.removeItem(deviceKey);}catch{ /* best-effort: failure is intentionally ignored */ }
  const registration=await pushWait(navigator.serviceWorker.getRegistration('/'));if(!current())return;
  const subscription=registration?await pushWait(registration.pushManager.getSubscription()):null;if(!current())return;
  if(subscription)await pushWait(subscription.unsubscribe());if(current())setMessage(all?'اعلان همهٔ دستگاه‌ها خاموش شد.':'اعلان این دستگاه خاموش شد.');
 });
 const change=(key:keyof Preferences,value:boolean)=>{const next={...settings.preferences,...pending,[key]:value};setPending(next);return run(async()=>{const data=await post({action:'preferences',preferences:next});if(current()){setSettings(data);draft.commit();setPending(null);setMessage('تنظیم نوع اعلان ذخیره شد.');}});};
 const reload=()=>setLoadVersion(version=>version+1);
 const value={settings:{...settings,preferences:{...settings.preferences,...pending}},loading,busy,supported,permission,deviceId,error,message,enable,testDisplay,reload,revoke,change};
 return <Context.Provider value={value}>{children}{invite&&<aside className="push-invite" role="region" aria-label="پیشنهاد اعلان"><strong>کارهای مهم را حتی با تب بسته ببینید</strong><p>می‌توانید اعلان‌های مربوط به مسئولیت خودتان را دریافت کنید. فعال‌کردن اختیاری است.</p><div className="push-actions"><ActionButton busy={busy} onClick={()=>void enable()}>فعال‌کردن اعلان</ActionButton><ActionButton tone="secondary" onClick={rememberOffer}>بعداً</ActionButton><ActionButton tone="secondary" onClick={rememberOffer}>نه، ممنون</ActionButton><ActionButton tone="secondary" onClick={()=>void openSettings()}>تنظیمات</ActionButton></div>{error&&<StatusNotice tone="error">{error}</StatusNotice>}</aside>}</Context.Provider>;
}

export function PushPreferences(){
 const state=useContext(Context);if(!state)return null;const {settings,loading,busy,supported,permission,deviceId,error,message,enable,testDisplay,reload,revoke,change}=state;
 const labels:{key:keyof Preferences;label:string}[]=[{key:'action',label:'نیازمند اقدام'},{key:'purchase',label:'خرید منتظر تحویل'},{key:'ncr',label:'عدم انطباق جدید'},{key:'approval',label:'تأییدهای منتظر'}];
 return <DraftForm draftId="settings:push" onSubmit={event=>event.preventDefault()}><section id="push-settings" className="push-settings"><WorkspaceCard title="اعلان‌های پس‌زمینه" description="اعلان فقط برای کارهای مربوط به دسترسی و مسئولیت خودتان ارسال می‌شود.">
  {loading?<p role="status">در حال دریافت تنظیمات اعلان…</p>:settings.configured===null?<ActionButton tone="secondary" onClick={reload}>دریافت دوبارهٔ تنظیمات</ActionButton>:<><p>{!supported?'این مرورگر از اعلان پس‌زمینه پشتیبانی نمی‌کند.':!settings.configured?'اعلان پس‌زمینه هنوز توسط مدیر فعال نشده است.':permission==='denied'?'اجازهٔ اعلان در مرورگر بسته است؛ از تنظیمات مرورگر بازش کنید.':deviceId?'اعلان روی این دستگاه فعال است.':'فعال‌کردن اعلان اختیاری است.'}</p>
  <div className="push-actions">{deviceId?<><ActionButton tone="secondary" busy={busy} onClick={()=>void revoke()}>خاموش‌کردن این دستگاه</ActionButton><ActionButton tone="secondary" busy={busy} onClick={()=>void testDisplay()}>آزمون نمایش اعلان</ActionButton></>:<ActionButton busy={busy} disabled={!supported||!settings.configured||permission==='denied'} onClick={()=>void enable()}>فعال‌کردن روی این دستگاه</ActionButton>}{settings.devices.length>0&&<ActionButton tone="secondary" busy={busy} onClick={()=>void revoke(true)}>خاموش‌کردن همهٔ دستگاه‌ها</ActionButton>}</div>
  <fieldset className="push-types" disabled={busy}><legend>نوع اعلان‌ها در همهٔ دستگاه‌های من</legend>{labels.map(({key,label})=><label key={key}><input type="checkbox" checked={settings.preferences[key]} onChange={event=>void change(key,event.target.checked)}/>{label}</label>)}</fieldset>
  {settings.devices.length>0&&<details><summary>دستگاه‌های فعال ({settings.devices.length.toLocaleString('fa-IR')})</summary><ul>{settings.devices.map(d=><li key={d.id}>{d.label||'مرورگر'}{d.id===deviceId?' · این دستگاه':''}</li>)}</ul></details>}
  {deviceId&&<small>آزمون نمایش، فقط اعلان محلی همین دستگاه را بررسی می‌کند؛ دریافت Push از سرور را تأیید نمی‌کند.</small>}
  <small>بستن اجباری مرورگر، تنظیمات باتری یا اختلال اینترنت ممکن است تحویل اعلان را متوقف کند. اعلان داخل سامانه مستقل باقی می‌ماند.</small></>}
  {message&&<StatusNotice tone="success">{message}</StatusNotice>}{error&&<StatusNotice tone="error">{error}</StatusNotice>}
 </WorkspaceCard></section></DraftForm>;
}
