import {useTaskNavCounters,UnreadNavDot} from '../../app/components/TaskNavBadges';
import{createRoot}from'react-dom/client';import{useRef,useEffect,useState}from'react';import{FormDraftProvider,DraftForm,useDraftState,useDraftActions}from'../../app/components/FormDraft';import{ModuleForm}from'../../app/components/workspaces/ModuleForm';import{useActionDialog}from'../../app/components/workspaces/WorkspaceShared';import{useUnsavedFormChanges}from'virtual:module-unsaved';import{writeDraftFiles}from'../../app/lib/form-draft-files.mjs';import{draftStorageKey}from'../../app/lib/form-draft-store.mjs';import'../../app/globals.css';import '../../app/release-theme.css';import '../../app/tasks.css';
const user={id:'usr-azizi',username:'fixture',displayName:'آزمون محلی',roleTitle:'سرپرست تولید',isActive:1,accessResolved:true,permissions:[{viewId:'module',canView:1,canRecord:1,canEdit:1,canApprove:0}]}as any,products=[{id:'STP',code:'STP-60P',name:'استپلر 60P',family:'استپلر',variant:'60P',isActive:1,bomStatus:'ready'}]as any,params=new URLSearchParams(location.search);
if(params.get('seed')==='idb'){const key=draftStorageKey(user.id,'production-module-operational');localStorage.removeItem(key);await writeDraftFiles(key+':fields',{version:1,updatedAt:Date.now(),fields:{productName:'استپلر 60P',module:'ربات پوشر',physicalMode:true},native:{notes:{value:'شرح بازیابی مستقل'}}});}
if(params.get('user')==='owner')user.id='fixture-owner'; if(params.get('user')==='statistics')user.id='usr-yazdan';
function Harness(){useUnsavedFormChanges();const{openDialog,dialogNode}=useActionDialog(),[revision,setRevision]=useState(0);useEffect(()=>{const confirm=(event:Event)=>{const detail=(event as CustomEvent).detail;detail.handled=true;void openDialog({title:'اطلاعات این فرم هنوز ثبت نشده',description:'با تغییر انتخاب یا مرجع فرم، بخشی از اطلاعات واردشده پاک یا جایگزین می‌شود.',confirmLabel:'تغییر انتخاب بدون ذخیره',cancelLabel:'ماندن در فرم',tone:'danger'}).then(value=>detail.complete(Boolean(value)));};window.addEventListener('bpa:confirm-form-context',confirm);return()=>window.removeEventListener('bpa:confirm-form-context',confirm);},[openDialog]);return <main className="content"><button type="button" onClick={()=>setRevision(value=>value+1)}>بازرندر والد</button><output data-parent-revision={revision}/><Status/><ModuleForm currentUser={user} products={[...products]} revisions={[]} bomLines={[]} records={[]} canRecord onSaved={async()=>{}}/>{dialogNode}</main>;}
function Status(){const d=useDraftActions(user.id==='usr-yazdan'?'production-module':'production-module-operational');return <output data-provider-hydrating={String(d.hydrating)}/>;}
function Noop(){const[count,setCount]=useDraftState('noop','count',0),[,setNan]=useDraftState('noop','nan',NaN),[zero,setZero]=useDraftState('noop','zero',0),[,setObject]=useDraftState('noop','object',{value:1}),actions=useDraftActions('noop'),renders=useRef(0);renders.current++;return <section data-noop-renders={renders.current} data-noop-hydrating={String(actions.hydrating)}><output data-count>{count}</output><output data-zero>{Object.is(zero,-0)?'-0':'+0'}</output><button onClick={()=>{setCount(v=>v);setNan(v=>v);setObject(v=>v);setZero(v=>v);}}>noop</button><button onClick={()=>{setCount(v=>v+1);setCount(v=>v+1);}}>increment twice</button><button onClick={()=>setZero(-0)}>negative zero</button></section>;}
function Nav(){
 const [owner,setOwner]=useState("first");
 const value=useTaskNavCounters(owner,true,true,"dashboard");
 return <main><output data-account>{owner}</output><button onClick={()=>setOwner("second")}>تعویض حساب</button>
 <aside className="sidebar collapsed open" style={{position:"static",transform:"none"}}><nav><div className="nav-section-items"><a href="#chat"><span>چت</span> {value.chat>0&&<UnreadNavDot label="چت ناخوانده"/>}</a>
 <a href="#tasks"><span>کارها</span> {Boolean(value.tasks?.messages)&&<UnreadNavDot label="کار ناخوانده"/>}</a></div></nav></aside></main>;
}
function Guard(){
 const {hasUnsavedFormChanges,discardUnsavedFormChanges}=useUnsavedFormChanges();
 const [defaultValue,setDefaultValue]=useState("اول");
 const [rows,setRows]=useDraftState<number[]>("guard","rows",[]);
 return <main className="content">
   <output data-dirty>{String(hasUnsavedFormChanges)}</output>
   <DraftForm draftId="guard"><input name="notes" aria-label="یادداشت"/><input readOnly name="server" value={defaultValue}/><input type="search" aria-label="جستجو"/><button type="button" onClick={()=>setDefaultValue("دوم")}>بارگذاری</button><button type="button" onClick={()=>setRows(prev=>[...prev,prev.length+1])}>افزودن ردیف</button>{rows.map(row=><input key={row} name={"row"+row}/>)}</DraftForm>
   <button type="button" onClick={discardUnsavedFormChanges}>خروج بدون ذخیره</button>
 </main>;
}
createRoot(document.getElementById('root')!).render(<FormDraftProvider userId={user.id}>{params.get('mode')==='noop'?<Noop/>:params.get('mode')==='guard'?<Guard/>:params.get('mode')==='nav'?<Nav/>:<Harness/>}</FormDraftProvider>);
