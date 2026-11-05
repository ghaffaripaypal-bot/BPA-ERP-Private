import {createRoot} from 'react-dom/client';
import {FormDraftProvider} from '../../app/components/FormDraft';
import {FinanceView} from '../../app/components/workspaces/FinanceView';
import {ProfileView} from '../../app/components/workspaces/ProfileView';
import DetailedAccessEditor from '../../app/components/DetailedAccessEditor';
import LeaveEntitlement from '../../app/components/LeaveEntitlement';
import {BankReconciliationPanel} from '../../app/components/BankReconciliation';
import {ApiKeyPanelView} from '../../app/components/ApiKeyPanel';
import {createApiKeyController} from '../../app/lib/api-key-controller';
import {useEffect,useState,useSyncExternalStore} from 'react';
import type {FactoryUser} from '../../app/components/workspaces/WorkspaceTypes';
import '../../app/globals.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const fixture=window as any,params=new URLSearchParams(location.search),mode=params.get('mode')||'finance',userId=params.get('user')||'draft-user';
fixture.__draftPosts=[];fixture.__draftSuccess=false;
const user:FactoryUser={id:userId,username:'original',displayName:'کاربر آزمایشی',roleTitle:'کارمند اداری',email:'original@example.test',mobile:'',isActive:1};
const accounts=[{id:'A1',accountType:'petty_cash',name:'تنخواه آزمون',bankName:'',accountNo:'',cardNo:'',iban:'',openingBalance:10000,isActive:1,balance:10000,revision:'fresh-account-revision'}];
const finance={accounts,transactions:[],tehranPayments:[],officialInvoices:[],categories:[],permissions:{canManage:true,canRecord:true}};
const accessRow={viewId:'finance',canView:1,canRecord:0,canEdit:0,canApprove:0,canDelete:0,canExport:Number(params.get('export')||0),canPrint:0};
const access={rows:params.has('accessRow')?[accessRow]:[],baseline:[],effective:[],revision:Number(params.get('revision')||7),displayName:'نقش آزمایشی',roleTitle:'کارمند اداری'};
let matchedAccess=access;
window.fetch=async(input,init)=>{
 const url=String(input),write=init?.method&&init.method!=='GET';
 if(write){
  const payload=JSON.parse(String(init.body||'{}'));fixture.__draftPosts.push({url,...payload});
  if(!fixture.__draftSuccess)return Response.json({error:'خطای آزمایشی سرور'},{status:503});
  if(url==='/api/profile')return Response.json({user:{...user,...payload}});
  if(url==='/api/admin/access'){matchedAccess={...access,rows:payload.rows,revision:8};return Response.json(matchedAccess);}
  if(url==='/api/leave-entitlement')return Response.json({balance:{personnelId:'P1',known:true,...payload,revision:8}});
  if(url==='/api/bank-reconciliation')return Response.json({});
  if(url==='/api/admin/api-keys')return Response.json({token:'bpa_live_'+ 'a'.repeat(48),apiKey:{id:'K1',label:payload.label,prefix:'bpa_live_test',expiresAt:payload.expiresAt,createdAt:'2026-11-05T00:00:00Z',revokedAt:'',status:'active',scopes:payload.scopes}});
  return Response.json({...finance,documentId:'created'});
 }
 if(url.startsWith('/api/profile'))return Response.json({user,passwordPolicy:{minLength:6}});
 if(url.startsWith('/api/admin/access'))return Response.json(matchedAccess);
 if(url.startsWith('/api/finance-counterparties'))return Response.json({counterparties:[],permissions:{canRecord:true,canManage:true,canMerge:true}});
 if(url.startsWith('/api/finance'))return Response.json(finance);
 if(url.startsWith('/api/bank-reconciliation'))return Response.json({accountId:'A1',settings:{dateToleranceDays:3,amountTolerance:0,revision:4},rows:[],matches:[],total:0,nextCursor:null,permissions:{canEdit:true,canApprove:true}});
 if(url==='/api/admin/api-keys')return Response.json({keys:[]});
 if(url.startsWith('/api/leave-entitlement'))return Response.json({balances:[],canManage:true});
 return Response.json({});
};
function Profile(){const [current,setCurrent]=useState(user);return <ProfileView currentUser={current} onChanged={setCurrent} onNavigate={()=>{}}/>;}
function Api(){const [controller]=useState(()=>createApiKeyController({canManage:true}));const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);useEffect(()=>{void controller.refresh();},[controller]);return <ApiKeyPanelView state={state} controller={controller}/>;}
const content=mode==='profile'?<Profile/>:mode==='access'?<DetailedAccessEditor kind="role" id={params.get('record')||'role-A'} items={[{id:'finance',label:'مالی',group:'مالی'}]} canEdit/>:mode==='entitlement'?<LeaveEntitlement personnel={[{id:'P1',fullName:'پرسنل آزمون'}]} canManage/>:mode==='bank'?<BankReconciliationPanel accounts={accounts}/>:mode==='api'?<Api/>:<FinanceView initialTab="transaction"/>;
createRoot(document.getElementById('root')!).render(<FormDraftProvider userId={userId}><main style={{padding:16}}>{content}</main></FormDraftProvider>);
