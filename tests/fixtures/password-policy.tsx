// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck
import {useState} from 'react';import {createRoot} from 'react-dom/client';import {Login} from '../../app/page';
import {UserAdminView} from '../../app/components/workspaces/UserAdminView';
import {ProfileView} from '../../app/components/workspaces/ProfileView';import {AppearanceProvider} from '../../app/components/Appearance';import {PushProvider} from '../../app/components/PushPreferences';import '../../app/globals.css';import '../../app/release-theme.css';import '../../app/appearance.css';import '../../app/design-system.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const mode=new URLSearchParams(location.search).get('mode')||'login';
const user={id:'synthetic-account',username:'synthetic.user',displayName:'کاربر آزمایشی',roleTitle:'ordinary',email:'',mobile:'09120000000',mustChangePin:1,isActive:1,permissions:[{viewId:'admin',canView:1,canEdit:1},{viewId:'admin:users',canView:1,canEdit:1},{viewId:'admin:roles',canView:0,canEdit:0}]};
window.policyRequests=[];
window.fetch=async(input,init)=>{const url=new URL(String(input),location.origin);window.policyRequests.push({path:url.pathname,query:url.search,method:init?.method||'GET'});
 if(url.pathname==='/api/admin/users'&&url.searchParams.has('passwordPolicy'))return Response.json({passwordPolicy:{minLength:6}});
 if(url.pathname==='/api/admin/users')return Response.json({users:[user]});
 if(url.pathname==='/api/profile')return Response.json({user,passwordPolicy:{minLength:6},apiTokens:[]});
 if(url.pathname==='/api/auth/pin-recovery')return Response.json({accepted:true,message:'کد آزمایشی؛ پیامکی ارسال نشد.'});
 if(url.pathname==='/api/appearance')return Response.json({preferences:{theme:'light',backgroundKey:''}});
 if(url.pathname==='/api/push')return Response.json({preferences:{},devices:[],configured:false,publicKey:''});
 if(url.pathname==='/api/profile/mfa')return Response.json({enabled:false});
 if(url.pathname==='/api/profile/login-methods')return Response.json({smsEnabled:false,secondFactorEnabled:false});
 if(url.pathname.startsWith('/api/admin/access'))return Response.json({permissions:[],revision:0});
 throw Error('Unexpected local path '+url.pathname);
};
function Harness(){const [users,setUsers]=useState([user,{...user,id:"synthetic-sensitive",username:"second.synthetic",roleTitle:"sensitive"}]);return mode==='login'?<Login onLogin={async()=>null}/>:<AppearanceProvider userId={user.id}><PushProvider userId={user.id}><main className="content" style={{padding:16}}>{mode==='admin'?<UserAdminView users={users} currentUser={user} onChanged={setUsers} onSessionChanged={()=>{}}/>:<ProfileView currentUser={user} onChanged={()=>{}} onNavigate={()=>{}}/>}</main></PushProvider></AppearanceProvider>;}
createRoot(document.getElementById('root')!).render(<Harness/>);
