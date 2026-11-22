/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
"use client";
import {createContext,forwardRef,useCallback,useContext,useEffect,useMemo,useRef,useState,useSyncExternalStore,type ComponentPropsWithoutRef,type Dispatch,type ReactNode,type SetStateAction} from 'react';
import {createDraftStore,credentialField,type DraftStore} from '../lib/form-draft-store.mjs';
import {readDraftFiles,writeDraftFiles,clearDraftFiles} from '../lib/form-draft-files.mjs';

type DraftRegistry={userId:string;store:(id:string)=>DraftStore};
const UserDrafts=createContext<DraftRegistry|null>(null),FormScope=createContext('');
const emptySubscribe=()=>()=>{},zero=()=>0;
export function FormDraftProvider({userId,children}:{userId:string;children:ReactNode}) {
 const registry=useMemo(()=>{
  const stores=new Map<string,DraftStore>();
  return {userId,store(id:string){
   const existing=stores.get(id);if(existing)return existing;
   let local:Storage|undefined;try{local=window.localStorage;}catch{/* IndexedDB remains available in some restricted browsers. */}
   const storage={getItem(key:string){return local?.getItem(key)||null;},setItem(key:string,raw:string){
    const snapshot=JSON.parse(raw);void writeDraftFiles(`${key}:fields`,snapshot).then(()=>{if(value.error())value.acknowledgePersistence();}).catch(()=>{});
    if(!local)throw Error('unavailable');
    try{local.setItem(key,raw);}catch(error){try{local.removeItem(key);local.setItem(key,JSON.stringify({version:1,updatedAt:snapshot.updatedAt,fields:{},native:{},pending:true}));}catch{/* Visible until IndexedDB acknowledges storage. */}throw error;}
   },removeItem(key:string){local?.removeItem(key);void clearDraftFiles(`${key}:fields`).catch(()=>{});}};
   const value:DraftStore=createDraftStore(userId,id,storage);
   const originalCommit=value.commit,originalClear=value.clear,key=value.key;
   value.commit=()=>{originalCommit();void clearDraftFiles(key).catch(()=>{});};
   value.clear=()=>{originalClear();void clearDraftFiles(key).catch(()=>{});};
   stores.set(id,value);const hydrationGeneration=value.generation();void readDraftFiles(`${key}:fields`).then(saved=>{if(saved&&hydrationGeneration===value.generation())value.hydrate(saved);}).catch(()=>{}).finally(()=>value.finishHydration());
   return value;
  }};
 },[userId]);
 return <UserDrafts.Provider value={registry}>{children}</UserDrafts.Provider>;
}
function useStore(id:string){const registry=useContext(UserDrafts),inherited=useContext(FormScope);const resolved=id||inherited;return registry&&resolved?registry.store(resolved):null;}
export function useDraftCommitter(){const registry=useContext(UserDrafts);return useCallback((id:string)=>registry?.store(id).commit(),[registry]);}
export function useFormDraftId(){return useContext(FormScope);}
export function useFormDraftOwner(){return useContext(UserDrafts)?.userId||'';}
export function useDraftState<T>(draftId:string,field:string,initial:T|(()=>T)):[T,Dispatch<SetStateAction<T>>] {
 const store=useStore(draftId),base=useMemo(()=>{store?.beginField(field);return typeof initial==='function'?(initial as ()=>T)():initial;},[store,field]),[local,setFallback]=useState(base),fallback=store?base:local;
 useSyncExternalStore(store?.subscribe||emptySubscribe,store?.version||zero,zero);
 const value=store?.get(field),valid=value!==undefined&&(fallback===null||Array.isArray(fallback)?fallback===null||Array.isArray(value):typeof fallback===typeof value);
 // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
 const current=(valid?value:fallback) as T,currentRef=useRef(current);currentRef.current=current;
 const set=useCallback<Dispatch<SetStateAction<T>>>(next=>{const result=typeof next==='function'?(next as (value:T)=>T)(currentRef.current):next;if(Object.is(result,currentRef.current))return;currentRef.current=result;if(store)store.set(field,result);else setFallback(result);},[store,field]);
 return [current,set];
}
export function useDraftActions(draftId:string) {
 const store=useStore(draftId);useSyncExternalStore(store?.subscribe||emptySubscribe,store?.version||zero,zero);
 return {commit:useCallback(()=>store?.commit(),[store]),clear:useCallback(()=>store?.clear(),[store]),hasDraft:store?.hasDraft()||false,hydrating:store?.hydrating()||false};
}
type Field=HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;
function eligible(field:Element):field is Field {
 return (field instanceof HTMLInputElement||field instanceof HTMLSelectElement||field instanceof HTMLTextAreaElement)&&!(field as HTMLInputElement).readOnly&&!field.closest('[data-no-draft],[role=search]')&&!credentialField([field.getAttribute('name'),field.id,field.getAttribute('autocomplete'),field.getAttribute('aria-label')].join(' '))&&!['password','file','submit','button','reset','hidden','search'].includes((field as HTMLInputElement).type);
}
function nativeValues(form:HTMLFormElement){const result:Record<string,unknown>={};for(const field of Array.from(form.elements)){if(!eligible(field)||!field.name)continue;const key=field.name;if(field instanceof HTMLInputElement&&['checkbox','radio'].includes(field.type))result[`${key}:${field.value}`]={checked:field.checked};else if(field instanceof HTMLSelectElement&&field.multiple)result[key]={selected:Array.from(field.selectedOptions).map(option=>option.value)};else result[key]={value:field.value};}return result;}
function applyNative(form:HTMLFormElement,saved:Record<string,any>) {
 for(const field of Array.from(form.elements)){if(!eligible(field)||!field.name)continue;const item=saved[field instanceof HTMLInputElement&&['checkbox','radio'].includes(field.type)?`${field.name}:${field.value}`:field.name];if(!item)continue;
  const proto=field instanceof HTMLSelectElement?HTMLSelectElement.prototype:field instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
  if('checked' in item&&field instanceof HTMLInputElement){Object.getOwnPropertyDescriptor(proto,'checked')?.set?.call(field,item.checked);}else if('value' in item){if(field instanceof HTMLSelectElement&&!Array.from(field.options).some(option=>option.value===item.value))continue;Object.getOwnPropertyDescriptor(proto,'value')?.set?.call(field,item.value);}else if(Array.isArray(item.selected)&&field instanceof HTMLSelectElement){for(const option of field.options)option.selected=item.selected.includes(option.value);}
  const key=field instanceof HTMLInputElement&&['checkbox','radio'].includes(field.type)?`${field.name}:${field.value}`:field.name;delete saved[key];
  field.dispatchEvent(new Event(field instanceof HTMLSelectElement?'change':'input',{bubbles:true}));
 }
}
export const DraftForm=forwardRef<HTMLFormElement,ComponentPropsWithoutRef<'form'>&{draftId:string;migrateNativeDraft?:(values:Record<string,unknown>)=>Record<string,unknown>}>(function DraftForm({draftId,migrateNativeDraft,children,onInputCapture,onChangeCapture,onClickCapture,...props},forwardedRef){
 const store=useStore(draftId),formRef=useRef<HTMLFormElement|null>(null),restored=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null),files=useRef<Record<string,File[]>>({});
 const [fileRestored,setFileRestored]=useState(false),[fileError,setFileError]=useState('');
 useSyncExternalStore(store?.subscribe||emptySubscribe,store?.version||zero,zero);
 const ref=useCallback((form:HTMLFormElement|null)=>{formRef.current=form;if(typeof forwardedRef==='function')forwardedRef(form);else if(forwardedRef)forwardedRef.current=form;},[forwardedRef]);
 useEffect(()=>{const form=formRef.current;if(!store||!form)return;restored.current=false;
  let generation=store.generation(),announcedRestore=false;let pending:Record<string,any>={},applying=false,restoreTimer:ReturnType<typeof setTimeout>|null=null;
  const restore=()=>{restoreTimer=null;if(generation!==store.generation()){generation=store.generation();pending={};restored.current=true;return;}if(!announcedRestore && store.restored() && Object.keys(store.snapshot().fields).length){announcedRestore=true;form.dispatchEvent(new Event('bpa:form-unsaved',{bubbles:true}));}if(!restored.current&&store.restored()&&Object.keys(store.native()).length){const saved={...store.native()};pending=migrateNativeDraft?migrateNativeDraft(saved):saved;restored.current=true;}if(!Object.keys(pending).length)return;applying=true;applyNative(form,pending);applying=false;form.dispatchEvent(new Event('bpa:form-unsaved',{bubbles:true}));};
  const scheduleRestore=()=>{if(!restoreTimer)restoreTimer=setTimeout(restore,0);};
  const unsubscribe=store.subscribe(scheduleRestore),observer=new MutationObserver(scheduleRestore);observer.observe(form,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled']});scheduleRestore();
  const touched=(event:Event)=>{if(applying)return;const field=event.target as HTMLInputElement;if(field?.name){delete pending[field.name];delete pending[`${field.name}:${field.value}`];}};form.addEventListener('input',touched,true);form.addEventListener('change',touched,true);
  let active=true;files.current={};setFileRestored(false);setFileError('');
  const fileGeneration=store.generation();void readDraftFiles(store.key).then(savedFiles=>{if(!active||!savedFiles||fileGeneration!==store.generation())return;const inputs=Array.from(form.querySelectorAll<HTMLInputElement>('input[type=file]:not([data-no-draft])'));for(const [key,list] of Object.entries(savedFiles)){const field=inputs.find((input,index)=>(input.name||`file-${index}`)===key);if(!field||files.current[key])continue;const transfer=new DataTransfer();for(const file of list)transfer.items.add(file);field.files=transfer.files;files.current[key]=list;field.dispatchEvent(new Event('bpa:draft-files-restored',{bubbles:true}));}setFileRestored(Object.keys(files.current).length>0);if(Object.keys(files.current).length)form.dispatchEvent(new Event('bpa:form-unsaved',{bubbles:true}));}).catch(()=>{if(active&&store.get('__files'))setFileError('بازیابی فایل پیش‌نویس ممکن نشد؛ فایل را دوباره انتخاب کنید.');});
  const invalidate=()=>{pending={};restored.current=true;if(restoreTimer)clearTimeout(restoreTimer);restoreTimer=null;};form.addEventListener('bpa:form-draft-cleared',invalidate);const committed=()=>{invalidate();store.commit();files.current={};setFileRestored(false);};form.addEventListener('bpa:form-committed',committed);
  const discard=()=>{invalidate();if(timer.current)clearTimeout(timer.current);timer.current=null;files.current={};setFileRestored(false);store.clear();};
  form.addEventListener('bpa:discard-draft',discard);
  // An approved context replacement must not replay the old form's DOM on remount.
  const replacing=()=>{invalidate();if(timer.current)clearTimeout(timer.current);timer.current=null;store.discardNative();};form.addEventListener('bpa:form-context-replacing',replacing);
  const unload=()=>{if(timer.current){clearTimeout(timer.current);timer.current=null;store.setNative(nativeValues(form));}};
  window.addEventListener('pagehide',unload);
  return()=>{active=false;form.removeEventListener('bpa:discard-draft',discard);form.removeEventListener('bpa:form-draft-cleared',invalidate);form.removeEventListener('bpa:form-context-replacing',replacing);unsubscribe();observer.disconnect();if(restoreTimer)clearTimeout(restoreTimer);form.removeEventListener('input',touched,true);form.removeEventListener('change',touched,true);unload();form.removeEventListener('bpa:form-committed',committed);window.removeEventListener('pagehide',unload);};
 },[store,migrateNativeDraft]);
 // Capture must not notify React: it runs before React's controlled-input handler.
 const save=()=>{if(!store||!formRef.current)return;store.edit();if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>{timer.current=null;if(formRef.current)store.setNative(nativeValues(formRef.current));},0);};
 const saveFile=(target:EventTarget)=>{if(!store||!(target instanceof HTMLInputElement)||target.type!=='file'||target.closest('[data-no-draft]')||credentialField(target.name))return;store.edit();const list=Array.from(target.files||[]),inputs=Array.from(formRef.current?.querySelectorAll('input[type=file]')||[]),key=target.name||`file-${inputs.indexOf(target)}`;files.current={...files.current,[key]:list};const saveGeneration=store.generation();void writeDraftFiles(store.key,files.current).then(()=>{if(saveGeneration!==store.generation())return;store.set('__files',Object.fromEntries(Object.entries(files.current).map(([id,items])=>[id,items.map(file=>({name:file.name,size:file.size,type:file.type}))])));setFileError('');}).catch(()=>setFileError('ذخیرهٔ فایل پیش‌نویس ممکن نشد؛ فرم را نبندید و فایل را نگه دارید.'));};
 const clear=()=>{if(timer.current)clearTimeout(timer.current);timer.current=null;store?.clear();files.current={};setFileRestored(false);formRef.current?.reset();formRef.current?.dispatchEvent(new Event('bpa:form-draft-cleared',{bubbles:true}));};
 return <FormScope.Provider value={draftId}><form {...props} ref={ref} data-draft-id={draftId} onInputCapture={event=>{if(eligible(event.target as Element))save();onInputCapture?.(event);}} onChangeCapture={event=>{saveFile(event.target);if(eligible(event.target as Element))save();onChangeCapture?.(event);}} onClickCapture={event=>{
   const target=event.target as Element;
   if(!target.closest('[data-draft-notice]'))store?.edit();
   if(store&&target.closest('button[type="button"]')&&!target.closest('[data-form-context],[data-draft-notice],[role="search"],[data-no-draft]')){
    const form=event.currentTarget, generation=store.generation(), before=JSON.stringify(store.snapshot().fields);
    // React's delegated click may update a draft field without a native input event.
    setTimeout(()=>{if(form.isConnected&&store.generation()===generation&&store.hasDraft()&&before!==JSON.stringify(store.snapshot().fields))
     form.dispatchEvent(new Event('bpa:form-unsaved',{bubbles:true}));},0);
   }
   onClickCapture?.(event);
  }}>
  {store&&(store.hasDraft()||store.error())&&<div className="notice form-draft-notice" data-draft-notice role={store.error()?'alert':'status'}><span>{store.error()||(store.restored()?'پیش‌نویس این فرم برای حساب شما بازیابی شد؛ پیش از ثبت بررسی کنید.':'پیش‌نویس این فرم روی همین دستگاه ذخیره شد؛ هنوز ثبت نهایی نشده است.')}</span>{store.hasDraft()&&<button type="button" className="secondary" onClick={clear}>پاک کردن پیش‌نویس</button>}</div>}
  {children}
  {fileError&&<p role="alert">{fileError}</p>}
  {fileRestored&&<p role="status">فایل‌های پیش‌نویس روی همین دستگاه بازیابی شدند. <button type="button" className="secondary" onClick={()=>{for(const input of formRef.current?.querySelectorAll<HTMLInputElement>('input[type=file]')||[])if(input.files?.length)input.dispatchEvent(new Event('change',{bubbles:true}));setFileRestored(false);}}>پردازش دوبارهٔ فایل‌های بازیابی‌شده</button></p>}
 </form></FormScope.Provider>;
});
