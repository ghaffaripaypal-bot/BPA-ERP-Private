const key='bpaNavigation';
let active=null;
const path=browser=>browser.location.pathname+browser.location.search+browser.location.hash;

// Only application-owned entries participate. Leaving this document is covered
// by the existing beforeunload guard. No form values enter history.state.
/** @param {any} options */
export function createAppHistory({browser,hasChanges,confirmLeave,apply,canNavigate=()=>true,onDenied=()=>{},session=browser.history.state?.[key]?.session||globalThis.crypto.randomUUID()}) {
  const history=browser.history;
  const initial=history.state?.[key];
  const initialIndex=initial?.session===session&&Number.isSafeInteger(initial.index)?initial.index:0;
  let current={index:initialIndex,url:path(browser)},pending=null,disposed=false;
  const state=(value,index)=>({...value,[key]:{session,index}});
  history.replaceState(state(history.state,initialIndex),'',current.url);
  const commit=(index,url)=>{const changed=url!==current.url;current={index,url};if(changed){apply();if(typeof browser.dispatchEvent==='function'&&typeof browser.Event==='function')browser.dispatchEvent(new browser.Event('bpa:location-applied'));}};
  const finish=()=>{
    if(!pending||!pending.atHome||pending.answer===null)return;
    if(!pending.answer){pending=null;return;}
    pending.phase='replay';
    history.go(pending.index-current.index);
  };
  const ask=()=>{
    if(!pending||pending.started)return;
    pending.started=true;
    const transition=pending;
    Promise.resolve().then(confirmLeave).then(answer=>{
      if(disposed||pending!==transition)return;
      transition.answer=Boolean(answer);finish();
    },()=>{if(!disposed&&pending===transition){transition.answer=false;finish();}});
  };
  const onPop=()=>{
    if(disposed)return;
    const entry=history.state?.[key],url=path(browser);
    if(entry?.session!==session||!Number.isSafeInteger(entry.index))return;
    const index=entry.index;
    if(pending){
      if(pending.phase==='replay'&&index===pending.index&&url===pending.url){pending=null;commit(index,url);return;}
      pending.atHome=index===current.index;
      if(!pending.atHome){history.go(current.index-index);return;}
      if(pending.phase==='replay'){pending=null;return;}
      if(pending.answer===null)ask();else finish();
      return;
    }
    if(url===current.url){current.index=index;return;}
    const permitted=canNavigate(url);
    if(permitted&&!hasChanges()){commit(index,url);return;}
    pending={index,url,phase:'restore',atHome:false,started:false,answer:permitted?null:false};
    if(!permitted)onDenied();
    // Restore the original entry before opening the asynchronous dialog. Cancel
    // keeps both URL and form; accept replays the actual history traversal.
    history.go(current.index-index);
  };
  browser.addEventListener('popstate',onPop);
  return {
    push(url,value={}){if(pending||disposed)return false;const index=current.index+1;history.pushState(state(value,index),'',url);current={index,url:path(browser)};return true;},
    replace(url,value={}){if(pending||disposed)return false;history.replaceState(state(value,current.index),'',url);current.url=path(browser);return true;},
    dispose(){disposed=true;pending=null;browser.removeEventListener('popstate',onPop);},
  };
}

/** @param {any} options */
export function installAppHistory(options){const controller=createAppHistory(options);active=controller;return()=>{controller.dispose();if(active===controller)active=null;};}
/** @param {any} value @param {string} unused @param {string} url */
export function pushAppLocation(value,unused,url){return active?active.push(url,value):(window.history.pushState(value,unused,url),true);}
/** @param {any} value @param {string} unused @param {string} url */
export function replaceAppLocation(value,unused,url){return active?active.replace(url,value):(window.history.replaceState(value,unused,url),true);}

/** Observe accepted application traversal, or native traversal in standalone fixtures.
 * @param {()=>void} listener @param {any} [browser]
 */
export function observeAppLocation(listener,browser=window){
 const onPop=()=>{if(!browser.history.state?.[key])listener();};
 browser.addEventListener('popstate',onPop);browser.addEventListener('bpa:location-applied',listener);
 return()=>{browser.removeEventListener('popstate',onPop);browser.removeEventListener('bpa:location-applied',listener);};
}
