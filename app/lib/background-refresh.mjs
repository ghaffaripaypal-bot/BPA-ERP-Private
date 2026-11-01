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
