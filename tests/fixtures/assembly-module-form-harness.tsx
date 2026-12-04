import {createRoot} from 'react-dom/client';
import {ModuleForm} from '../../app/components/workspaces/ModuleForm';
import {FormDraftProvider} from '../../app/components/FormDraft';
import type {CatalogProduct,FactoryUser} from '../../app/components/workspaces/WorkspaceTypes';
import '../../app/globals.css';import '../../app/release-theme.css';
const actor=new URLSearchParams(location.search).get('actor'),azizi=actor==='azizi',zamani=actor==='zamani',canRecord=actor!=='viewer';
const user={id:azizi?'usr-azizi':zamani?'usr-milad-zamani':canRecord?'usr-yazdan':'viewer',username:'test',email:'',mobile:'',displayName:'آزمون',roleTitle:'سرپرست تولید',isActive:1,accessResolved:true,permissions:[{roleTitle:'سرپرست تولید',viewId:'module',canView:1,canRecord:Number(canRecord),canEdit:Number(canRecord),canApprove:0}]} as FactoryUser;
const products=[
 {id:'STP',code:'STP-60P',name:'استپلر 60P',family:'استپلر',variant:'60P',isActive:1,bomStatus:'ready'},
 {id:'T10',code:'BPS-10',name:'تروکار 10 سینگل',family:'تروکار',variant:'10',isActive:1,bomStatus:'ready'},
 {id:'T12',code:'BPS-12',name:'تروکار 12 سینگل',family:'تروکار',variant:'12',isActive:1,bomStatus:'ready'},
 {id:'F18',code:'PA-BF-18',name:'فورسپس سایز 18',family:'فورسپس',variant:'18',isActive:1,bomStatus:'ready'},
 {id:'F23',code:'PA-BF-23',name:'فورسپس سایز 23',family:'فورسپس',variant:'23',isActive:1,bomStatus:'ready'},
] as CatalogProduct[];
if(new URLSearchParams(location.search).has('optical'))products.push(
 {id:'SYN-OPT',code:'SYN-OPT',name:'تروکار اپتیکال',family:'تروکار',variant:'اپتیکال',isActive:1,bomStatus:'ready'} as CatalogProduct);
window.addEventListener('bpa:confirm-form-context',event=>{const d=(event as CustomEvent<{handled:boolean;complete:(yes:boolean)=>void}>).detail;d.handled=true;d.complete(true);});
const form=<main dir="rtl" className="content"><ModuleForm currentUser={user} products={products} revisions={[]} bomLines={[]} records={[]} canRecord={canRecord} onSaved={async()=>{}}/></main>;
createRoot(document.getElementById('root')!).render(azizi?<FormDraftProvider userId={user.id}>{form}</FormDraftProvider>:form);
