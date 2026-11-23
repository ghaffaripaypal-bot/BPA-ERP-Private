import {defaultMotif,motifById,renderMotif} from './notification-motifs.mjs';
const choiceKey=user=>'bpa:notification-motif:'+user;
export function selectedMotif(user){
 try{return motifById(localStorage.getItem(choiceKey(user))).id;}catch{return defaultMotif;}
}
export function selectMotif(user,id){
 if(!user||motifById(id).id!==id)return false;
 try{localStorage.setItem(choiceKey(user),id);window.dispatchEvent(new Event('bpa-notification-motif-changed'));return true;}
 catch{return false;}
}
const prefKey=user=>'bpa:notification-sound:'+user;
export const preferenceEvent='bpa-notification-sound-preference';
let context,connection;
const cursors=new Map();
export function soundEnabled(user){
 try{return Boolean(user&&localStorage.getItem(prefKey(user))==='on');}catch{return false;}
}
export function soundSupported(){
 try{return typeof window!=='undefined'&&Boolean(window.AudioContext||window.webkitAudioContext)&&Boolean(window.indexedDB);}catch{return false;}
}
export function resetSound(user){cursors.delete(user);}
export async function unlockSound(){
 try{
  const Audio=window.AudioContext||window.webkitAudioContext;
  context??=new Audio();
  if(context.state!=='running')await context.resume();
  return context.state==='running';
 }catch{return false;}
}
const buffers=new Map();
let playing;
function tone(id){
 if(context?.state!=='running')return false;
 try{
  const motif=motifById(id),now=context.currentTime;
  if(!buffers.has(motif.id)){
   const rate=24000,data=renderMotif(motif.id,rate),buffer=context.createBuffer(1,data.length,rate);
   buffer.copyToChannel(data,0);buffers.set(motif.id,buffer);
  }
  if(playing){
   playing.gain.gain.cancelScheduledValues(now);
   playing.gain.gain.setTargetAtTime(0,now,0.007);
   playing.source.stop(now+0.035);
  }
  const source=context.createBufferSource(),gain=context.createGain();
  source.buffer=buffers.get(motif.id);source.connect(gain);gain.connect(context.destination);
  const voice={source,gain};playing=voice;
  source.onended=()=>{source.disconnect();gain.disconnect();if(playing===voice)playing=undefined;};
  source.start();return true;
 }catch{return false;}
}
export async function sampleSound(id=defaultMotif){return await unlockSound()&&tone(id);}
export async function setSoundPreference(user,enabled){
 if(!user||enabled&&(!soundSupported()||!await sampleSound(selectedMotif(user))))return false;
 try{
  if(enabled)localStorage.setItem(prefKey(user),'on');else localStorage.removeItem(prefKey(user));
  resetSound(user);window.dispatchEvent(new Event(preferenceEvent));return true;
 }catch{return false;}
}
// IndexedDB serializes same-store read/write transactions across tabs. Only the first
// audio-ready tab can claim an event. No notification text enters device storage.
function openClaims(){
 if(!connection){
  connection=new Promise((resolve,reject)=>{
   const request=indexedDB.open('bpa-notification-audio',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('heard',{keyPath:['user','id']}).createIndex('heardAt','heardAt');
   request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  }).catch(error=>{connection=undefined;throw error;});
 }
 return connection;
}
async function claim(user,ids){
 const database=await openClaims();
 return new Promise((resolve,reject)=>{
  const tx=database.transaction('heard','readwrite'),store=tx.objectStore('heard');let fresh=false;
  const old=store.index('heardAt').openKeyCursor(IDBKeyRange.upperBound(Date.now()-300000));
  old.onsuccess=()=>{const cursor=old.result;if(cursor){store.delete(cursor.primaryKey);cursor.continue();}};
  for(const id of ids){
   const found=store.getKey([user,id]);
   found.onsuccess=()=>{if(found.result===undefined){store.put({user,id,heardAt:Date.now()});fresh=true;}};
  }
  tx.oncomplete=()=>resolve(fresh);tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
 });
}
export async function observePersonalSound(user,snapshot,isCurrent=()=>true){
 if(!isCurrent()||!soundEnabled(user)||!Number.isFinite(snapshot?.serverTime)||!Array.isArray(snapshot.events))return;
 const now=snapshot.serverTime,previous=cursors.get(user),seen=new Map(previous?.seen);
 if(previous&&now<previous.time){resetSound(user);return;}
 const fresh=[];
 for(const [id,at] of seen)if(at<now-90000)seen.delete(id);
 for(const event of snapshot.events){
  if(typeof event.id!=='string'||!Number.isFinite(event.at)||event.at<now-45000||event.at>now+1000)continue;
  if(previous&&!seen.has(event.id)&&event.at>=previous.time-1000)fresh.push(event.id);
  seen.set(event.id,event.at);
 }
 cursors.set(user,{time:now,seen});
 if(!previous||now-previous.time>30000||!fresh.length||context?.state!=='running')return;
 try{if(await claim(user,fresh)&&isCurrent()&&soundEnabled(user))tone(selectedMotif(user));}catch{/* Storage is unavailable; preserve silent, private operation. */}
}

export function installNotificationPolling(owner,refreshNotifications,interval=10000){
    resetSound(owner);
    const refresh=()=>{if(document.visibilityState==='visible'||soundEnabled(owner))void refreshNotifications();};
    const changed=(event)=>{if(event instanceof StorageEvent&&event.key!==null&&event.key!=='bpa:notification-sound:'+owner)return;resetSound(owner);refresh();};
    const unlock=()=>{if(soundEnabled(owner))void unlockSound();};
    const offline=()=>resetSound(owner);
    window.addEventListener(preferenceEvent,changed);window.addEventListener('storage',changed);window.addEventListener('offline',offline);window.addEventListener('online',changed);
    document.addEventListener('pointerdown',unlock);document.addEventListener('keydown',unlock);
    const timer=window.setInterval(refresh,interval);window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);
    return()=>{resetSound(owner);window.clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);
      window.removeEventListener(preferenceEvent,changed);window.removeEventListener('storage',changed);window.removeEventListener('offline',offline);window.removeEventListener('online',changed);
      document.removeEventListener('pointerdown',unlock);document.removeEventListener('keydown',unlock);};
}
