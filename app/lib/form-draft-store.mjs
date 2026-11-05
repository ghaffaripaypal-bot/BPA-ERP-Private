// Browser-local input drafts. These are never authorization, revisions or saved records.
export const credentialField = name => /password|passwd|passphrase|otp|(?:^|[^a-z])pin|confirmPin|privateKey|apiKey|token|secret|verificationCode|recoveryCode|authCode|one-time-code|رمز|کد.?تأیید/i.test(String(name));
export function safeDraftValue(value) {
 if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
 if (typeof value === 'number') return Number.isFinite(value)?value:null;
 if (Array.isArray(value)) return value.map(safeDraftValue);
 if (value && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value).filter(([key])=>!credentialField(key)&&!['__proto__','constructor','prototype'].includes(key)).map(([key,item])=>[key,safeDraftValue(item)]));
 return null;
}
export const draftStorageKey=(userId,formId)=>`bpa-form-draft-v1:${encodeURIComponent(userId)}:${encodeURIComponent(formId)}`;
export function createDraftStore(userId,formId,storage) {
 const key=draftStorageKey(userId,formId),listeners=new Set(),touched=new Set();let fields={},native={},revision=0,muted=false,restored=false,problem='',updatedAt=0,hydrating=true,generation=0;
 try { const saved=JSON.parse(storage?.getItem(key)||'null');if(saved?.version===1&&saved.fields&&typeof saved.fields==='object'&&!Array.isArray(saved.fields)){fields=safeDraftValue(saved.fields);native=safeDraftValue(saved.native||{});restored=true;updatedAt=saved.updatedAt||0;} } catch {/* Invalid drafts are ignored, never applied as executable data. */}
 const notify=()=>{revision++;for(const listener of listeners)listener();};
 const persist=()=>{if(muted)return;updatedAt=Date.now();try{storage?.setItem(key,JSON.stringify({version:1,updatedAt,fields:safeDraftValue(fields),native:safeDraftValue(native)}));problem='';}catch{problem='ذخیرهٔ پیش‌نویس روی این دستگاه ممکن نشد؛ فرم را نبندید و فضای مرورگر را بررسی کنید.';}};
 const reset=()=>{generation++;fields={};native={};restored=false;muted=true;try{storage?.removeItem(key);problem='';}catch{problem='پاک‌کردن پیش‌نویس روی این دستگاه ممکن نشد.';}notify();};
 return {key,subscribe(listener){listeners.add(listener);return()=>listeners.delete(listener);},version:()=>revision,
  get:field=>fields[field],native:()=>native,restored:()=>restored,error:()=>problem,
  generation:()=>generation,beginField(field){if(muted)delete fields[field];},
  hydrating:()=>hydrating,finishHydration(){hydrating=false;notify();},
  hasDraft:()=>!muted&&(restored||Object.keys(fields).length>0||Object.keys(native).length>0),
  edit(){muted=false;},
  set(field,value){if(credentialField(field))return;touched.add(field);fields={...fields,[field]:safeDraftValue(value)};persist();notify();},
  setNative(value){touched.add('__native');native=safeDraftValue(value);persist();notify();},
  discardNative(){generation++;touched.add('__native');native={};restored=false;persist();notify();},
  hydrate(saved){if(muted||saved?.version!==1||(saved.updatedAt||0)<updatedAt)return;const safe=safeDraftValue(saved);for(const [field,value]of Object.entries(safe.fields||{}))if(!touched.has(field))fields[field]=value;if(!touched.has('__native'))native=safe.native||{};restored=Object.keys(fields).length>0||Object.keys(native).length>0;updatedAt=Math.max(updatedAt,saved.updatedAt||0);notify();},
  snapshot:()=>({version:1,updatedAt,fields:safeDraftValue(fields),native:safeDraftValue(native)}),
  acknowledgePersistence(){problem='';notify();},
  commit(){generation++;muted=true;restored=false;native={};try{storage?.removeItem(key);problem='';}catch{problem='پاک‌کردن پیش‌نویس روی این دستگاه ممکن نشد.';}notify();},clear:reset,
 };
}
