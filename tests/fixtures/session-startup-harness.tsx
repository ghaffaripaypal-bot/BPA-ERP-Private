import {createRoot} from 'react-dom/client';
import Home from '../../app/page';
import '../../app/globals.css';import '../../app/release-theme.css';import '../../app/appearance.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
let reads=0;
const params=new URLSearchParams(location.search),bodyStall=params.has('body'),persistent=params.has('persistent');
let lastActivityRequest=0;
const user={id:'SESSION-BROWSER-FIXTURE',displayName:'کاربر آزمایشی',username:'local-user',roleTitle:'کارمند اداری',email:'',mobile:'',avatarKey:'',mustChangePin:0,accessResolved:true,permissions:[{viewId:'dashboard',canView:1}]};
window.fetch=async(input,init={})=>{
 if(persistent&&String(input)==='/api/auth/activity'){
  document.body.dataset.sessionActivityRequests=String(++lastActivityRequest);
  document.body.dataset.sessionAudience=JSON.parse(String(init.body)).userId;
  return Response.json({}, {status:Number(document.body.dataset.sessionActivityStatus||503)});
 }
 if(persistent&&String(input)==='/api/auth/logout'){
  document.body.dataset.sessionLogoutRequests=String(Number(document.body.dataset.sessionLogoutRequests||0)+1);
  return Response.json({loggedOut:true});
 }
 if(persistent&&String(input)==='/api/appearance')return Response.json({preferences:{theme:'light',backgroundKey:''}});
 if(init.method&&init.method!=='GET')throw Error('Writes prohibited');
 if(String(input)==='/api/auth/me'){
  document.body.dataset.sessionReads=String(++reads);
  if(persistent)return Response.json({user});
  if(reads===1)return bodyStall?new Response(new ReadableStream({start(){}})):new Promise(()=>{});
  return Response.json({user:null},{status:401});
 }
 return Response.json({});
};
createRoot(document.getElementById('root')!).render(<Home/>);
