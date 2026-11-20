// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic records only; real production editor.
import {createRoot} from 'react-dom/client';
import {FormDraftProvider} from '../../app/components/FormDraft';
import {BomView} from '../../app/components/workspaces/BomView';
import {ActionDialog} from '../../app/components/workspaces/WorkspaceShared';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
const data=window.__bomQuantityData;
createRoot(document.getElementById('root')!).render(new URLSearchParams(location.search).has('legacy-dialog')
  ? <ActionDialog options={{title:'دیالوگ بدون اعتبارسنج سفارشی',fields:[{name:'note',label:'یادداشت',value:'اولیه',required:true}]}} onCancel={()=>{}} onConfirm={values=>window.__dialogResult=values}/>
  : <FormDraftProvider userId={data?.currentUser?.id||'usr-local'}><main className="content" style={{padding:16}}><BomView {...data} loading={false} loadError="" onRetry={()=>{}} onChanged={async()=>{}}/></main></FormDraftProvider>);
