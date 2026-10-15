import {createRoot} from 'react-dom/client';
import Home from '../../app/page';
import '../../app/globals.css';import '../../app/release-theme.css';import '../../app/appearance.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
let reads=0;const bodyStall=new URLSearchParams(location.search).has('body');
window.fetch=async(input,init={})=>{
 if(init.method&&init.method!=='GET')throw Error('Writes prohibited');
 if(String(input)==='/api/auth/me'){
  document.body.dataset.sessionReads=String(++reads);
  if(reads===1)return bodyStall?new Response(new ReadableStream({start(){}})):new Promise(()=>{});
  return Response.json({user:null},{status:401});
 }
 return Response.json({});
};
createRoot(document.getElementById('root')!).render(<Home/>);
