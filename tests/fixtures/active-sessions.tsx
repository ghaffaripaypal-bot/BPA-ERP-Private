import {createRoot} from 'react-dom/client';
import {ActiveSessions} from '../../app/components/ActiveSessions';
import '../../app/globals.css';import '../../app/release-theme.css';import '../../app/design-system.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
let sessions=[{id:'a'.repeat(64),device:'رایانه ویندوز',browser:'Chrome',ip:'نامشخص',current:true,createdAt:'2026-10-28 05:00:00',lastActiveAt:'2026-10-28 05:05:00',expiresAt:'2026-10-28 08:05:00'},{id:'b'.repeat(64),device:'نامشخص',browser:'نامشخص',ip:'نامشخص',current:false,createdAt:'2026-10-27 18:00:00',lastActiveAt:null,expiresAt:'2026-10-28 08:05:00'}];
Object.assign(window,{sessionPosts:[],sessionReads:0});
window.fetch=async(_input,init)=>{
 if(init?.method==='POST'){const p=JSON.parse(String(init.body));(window as any).sessionPosts.push(p);sessions=sessions.filter(s=>p.action==='revoke-others'?s.current:s.id!==p.id);return Response.json({revoked:1,loggedOut:p.id==='a'.repeat(64)});}
 (window as any).sessionReads++;return Response.json({sessions});
};
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:16}}><ActiveSessions onLoggedOut={()=>document.body.dataset.loggedOut='yes'}/></main>);
