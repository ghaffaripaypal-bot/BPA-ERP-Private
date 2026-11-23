import {createRoot} from 'react-dom/client';
import {useEffect} from 'react';
import {PersonalSoundPreference} from '../../app/components/PersonalSoundPreference';
import {installNotificationPolling,observePersonalSound,resetSound,soundEnabled} from '../../app/lib/personal-sound.mjs';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
function Fixture(){
 const user=new URLSearchParams(location.search).get('user')||'test-user';
 useEffect(()=>{
  let live=true,busy=false;
  async function poll(){
   if(!live||busy||!soundEnabled(user))return;busy=true;
   try{
    const data=await (await fetch('/__personal-sound-fixture',{cache:'no-store'})).json();
    await observePersonalSound(user,data,()=>live);
    document.body.dataset.observed=String(data.serverTime);
   }catch{resetSound(user);}finally{busy=false;}
  }
  const cleanup=installNotificationPolling(user,poll,100);
  return()=>{live=false;cleanup();};
 },[user]);
 return <><PersonalSoundPreference userId={user}/><button type="button">ادامهٔ کار</button></>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
