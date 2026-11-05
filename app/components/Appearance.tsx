'use client';
import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {DraftForm,useDraftState,useDraftActions} from './FormDraft';
type Preferences={theme:'light'|'dark';backgroundKey:string};
type AppearanceContext={preferences:Preferences;loading:boolean;saving:boolean;error:string;message:string;save:(change:Partial<Preferences>&{removeBackground?:boolean})=>Promise<void>;upload:(file:File)=>Promise<void>};
const AppearanceContext=createContext<AppearanceContext|null>(null);
const defaults:Preferences={theme:'light',backgroundKey:''};
export function AppearanceProvider({userId,children}:{userId:string;children:ReactNode}) {
  const [pending,setPending]=useDraftState<Partial<Preferences>&{removeBackground?:boolean}|null>('settings:appearance','pending',null),draft=useDraftActions('settings:appearance');
  const [preferences,setPreferences]=useState<Preferences>(defaults),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  useEffect(()=>{
    let active=true;
    try {const cached=JSON.parse(localStorage.getItem(`bpa-appearance:${userId}`)||'null');if(cached&&['light','dark'].includes(cached.theme))setPreferences({theme:cached.theme,backgroundKey:String(cached.backgroundKey||'')});}catch{/* cache is optional */}
    void fetch('/api/appearance',{cache:'no-store'}).then(async response=>{const data=await response.json();if(!response.ok)throw new Error(data.error||'دریافت تنظیمات ظاهر انجام نشد.');if(active)setPreferences(data.preferences);}).catch(err=>{if(active)setError(err.message);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[userId]);
  useEffect(()=>{
    const root=document.documentElement;
    root.dataset.bpaTheme=preferences.theme;
    root.dataset.bpaBackground=preferences.backgroundKey?'true':'false';
    root.style.setProperty('--bpa-background-image',preferences.backgroundKey?`url("/api/files?key=${encodeURIComponent(preferences.backgroundKey)}")`:'none');
    try{localStorage.setItem(`bpa-appearance:${userId}`,JSON.stringify(preferences));}catch{/* cache is optional */}
    return()=>{delete root.dataset.bpaTheme;delete root.dataset.bpaBackground;root.style.removeProperty('--bpa-background-image');};
  },[preferences,userId]);
  const commit=async (request:()=>Promise<Response>)=>{
    if(saving)return;setSaving(true);setError('');setMessage('');
    try {const response=await request(),data=await response.json();if(!response.ok)throw new Error(data.error||'ذخیره تنظیمات ظاهر انجام نشد.');setPreferences(data.preferences);draft.commit();setPending(null);setMessage('ظاهر حساب شما ذخیره شد.');}catch(err){setError(err instanceof Error?err.message:'ذخیره تنظیمات انجام نشد.');}finally{setSaving(false);}
  };
  const save=(change:Partial<Preferences>&{removeBackground?:boolean})=>{setPending(change);return commit(()=>fetch('/api/appearance',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({theme:preferences.theme,...change})}));};
  const upload=async(file:File)=>{
    if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>2*1024*1024){setError('عکس PNG، JPG یا WebP و حداکثر ۲ مگابایت انتخاب کنید.');return;}
    await commit(()=>fetch('/api/appearance',{method:'POST',headers:{'Content-Type':file.type},body:file}));
  };
  return <AppearanceContext.Provider value={{preferences:{...preferences,...pending},loading,saving,error,message,save,upload}}>{children}</AppearanceContext.Provider>;
}
export function AppearanceSettings() {
  const context=useContext(AppearanceContext);if(!context)return null;
  const {preferences,loading,saving,error,message,save,upload}=context;
  return <DraftForm draftId="settings:appearance" onSubmit={event=>event.preventDefault()}><article className="panel appearance-settings" aria-label="ظاهر شخصی سامانه">
    <div className="panel-head"><div><h3>ظاهر شخصی سامانه</h3><p>حالت نمایش و پس‌زمینه فقط برای حساب شما ذخیره می‌شود.</p></div></div>
    <div className="appearance-options" role="group" aria-label="حالت نمایش">
      <button type="button" aria-pressed={preferences.theme==='light'} disabled={loading||saving} onClick={()=>void save({theme:'light'})}><span aria-hidden="true">☀</span> روشن</button>
      <button type="button" aria-pressed={preferences.theme==='dark'} disabled={loading||saving} onClick={()=>void save({theme:'dark'})}><span aria-hidden="true">☾</span> تاریک</button>
    </div>
    <div className="appearance-background">
      {preferences.backgroundKey&&<img src={`/api/files?key=${encodeURIComponent(preferences.backgroundKey)}`} alt="پس‌زمینهٔ شخصی شما"/>}
      <label className="backup-file">انتخاب عکس پس‌زمینه<input type="file" accept="image/png,image/jpeg,image/webp" disabled={loading||saving} onChange={event=>{const file=event.target.files?.[0];if(file)void upload(file);event.target.value='';}}/></label>
      {preferences.backgroundKey&&<button type="button" className="secondary" disabled={saving||loading} onClick={()=>void save({removeBackground:true})}>برداشتن پس‌زمینه</button>}
      <small>PNG، JPG یا WebP · حداکثر ۲ مگابایت</small>
    </div>
    {loading&&<p role="status">در حال دریافت تنظیمات…</p>}{saving&&<p role="status">در حال ذخیره…</p>}{message&&<p role="status">{message}</p>}{error&&<p className="error" role="alert">{error}</p>}
  </article></DraftForm>;
}
