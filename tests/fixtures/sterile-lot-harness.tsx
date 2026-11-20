// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic, localhost-only inventory; no real API requests.
import {createRoot} from 'react-dom/client';
import {SterileDispatchView} from '../../app/components/workspaces/SterileDispatchView';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local only');
const lots=['','LOT-A',' — ','0','-','بدون','نامشخص','LOT-B','   ','بدون-۱۲'];
const items=Object.freeze(lots.map((lotNumber,n)=>Object.freeze({id:'I'+n,itemName:'محصول آزمایشی '+n,unit:'عدد',currentQty:10,lotNumber})));
window.fixtureItems=items;
window.submissions=[];
window.fetch=async(input,init={})=>{
 if(String(input)!=='/api/sterile-dispatches'||init.method!=='POST')throw Error('Unexpected synthetic request '+input);
 const payload=JSON.parse(init.body);window.submissions.push(payload);
 return Response.json({items,dispatches:[]},{status:201,headers:{'Idempotency-Key':new Headers(init.headers).get('Idempotency-Key'),'Idempotency-Status':'committed'}});
};
createRoot(document.getElementById('root')!).render(<main className="content"><SterileDispatchView currentUser={{id:'LOCAL-LOT-USER'}} items={items} untraceableCount={6} dispatches={[]} canCreate={!location.search.includes('viewonly')} onChanged={async()=>{}}/></main>);
