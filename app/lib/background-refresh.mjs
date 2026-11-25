// Operational polling must not interrupt typing, a dirty form, an upload or a dialog.
export function canBackgroundRefresh(document) {
 if(document.visibilityState!=='visible')return false;
 if(document.querySelector('form[data-bpa-unsaved="true"], [role="dialog"], dialog[open], [aria-busy="true"]'))return false;
 const active=document.activeElement;
 return !active?.matches?.('input,textarea,select,[contenteditable="true"],[role="combobox"],[role="searchbox"]');
}
export function installBackgroundRefresh({browser,document,refresh,intervalMs=30000}){
 let running=false,disposed=false;
 const tick=async()=>{
  if(disposed||running||!canBackgroundRefresh(document))return;
  running=true;
  try{await refresh();}catch{/* Individual data loaders retain their own errors. */}finally{running=false;}
 };
 const timer=browser.setInterval(tick,intervalMs);
 browser.addEventListener('focus',tick);document.addEventListener('visibilitychange',tick);
 return()=>{disposed=true;browser.clearInterval(timer);browser.removeEventListener('focus',tick);document.removeEventListener('visibilitychange',tick);};
}

const versionReloadKey = 'bpa:installed-client-version-reload';

function newerVersion(left, right) {
 const parts = value => typeof value === 'string' && /^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(value) ? value.split('.').map(Number) : null;
 const newer = parts(left), older = parts(right);
 if (!newer || !older) return false;
 const difference = newer.findIndex((value, index) => value !== older[index]);
 return difference !== -1 && newer[difference] > older[difference];
}

/** @param {{browser: Window, document: Document, localVersion: string, onUpdate: (state: 'deferred' | 'manual' | null) => void}} options */
export function installClientVersionRefresh({ browser, document, localVersion, onUpdate }) {
 let available = '', disposed = false, reloading = false;
 /** @type {AbortController | undefined} */
 let request;

 function apply(automatic = false) {
  if (disposed || reloading || !available) return false;
  // A digest tap may still be waiting for hydration or its authorized destination.
  if (!canBackgroundRefresh(document) || (automatic && new URL(browser.location.href).searchParams.has('nativeNotice'))) {
   onUpdate('deferred');
   return false;
  }
  try {
   const attempted = browser.sessionStorage.getItem(versionReloadKey);
   if (automatic && attempted && !newerVersion(available, attempted)) {
    onUpdate('manual');
    return false;
   }
   browser.sessionStorage.setItem(versionReloadKey, available);
  } catch {
   if (automatic) {
    onUpdate('manual');
    return false;
   }
  }
  reloading = true;
  browser.location.reload();
  return true;
 }

 async function check() {
  if (disposed || reloading || request || document.visibilityState !== 'visible') return;
  const controller = new AbortController();
  request = controller;
  const timeout = browser.setTimeout(() => controller.abort(), 12000);
  try {
   const response = await browser.fetch('/api/client-version', {
    cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal,
   });
   if (!response.ok || disposed) return;
   const { version } = await response.json();
   if (disposed || controller.signal.aborted) return;
   available = newerVersion(version, localVersion) ? version : '';
   if (available) apply(true);
   else onUpdate(null);
  } catch {
   // A transient host or network failure leaves this document undisturbed.
  } finally {
   browser.clearTimeout(timeout);
   request = undefined;
  }
 }

 const timer = browser.setInterval(check, 120000);
 browser.addEventListener('focus', check);
 document.addEventListener('visibilitychange', check);
 void check();
 return {
  apply: () => apply(false),
  dispose() {
   disposed = true;
   request?.abort();
   browser.clearInterval(timer);
   browser.removeEventListener('focus', check);
   document.removeEventListener('visibilitychange', check);
  },
 };
}
