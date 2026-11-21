'use client';
import {useCallback,useEffect,useMemo,useState} from "react";
import "./org-chart.css";

type Grant={registrarUserId:string;name?:string;canRegisterLeave:number;canRegisterOvertime:number};
type Person={id:string;personnelNo:string;fullName:string;department?:string;jobTitle?:string;supervisorUserId:string;supervisorName?:string;grants:Grant[]};
type Account={id:string;name:string;role:string;personnelId?:string};
type Tree={people:Person[];accounts:Account[];unassigned:Person[];permissions:{canEdit:boolean}};

const initials=(name:string)=>name.replace(/[\s\u200c]+/g," ").trim().split(" ").slice(0,2).map(part=>part[0]||"").join("")||"—";

export function OrgChartView(){
  const [data,setData]=useState<Tree>({people:[],accounts:[],unassigned:[],permissions:{canEdit:false}});
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [query,setQuery]=useState("");
  const [selectedId,setSelectedId]=useState("");
  const [supervisorUserId,setSupervisorUserId]=useState("");
  const [grants,setGrants]=useState<Grant[]>([]);
  const [addRegistrar,setAddRegistrar]=useState("");
  const [saving,setSaving]=useState(false);
  const [expanded,setExpanded]=useState<Record<string,boolean>>({});

  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{
      const response=await fetch("/api/payroll?scope=org-chart",{cache:"no-store"});
      const body=await response.json();
      if(!response.ok)throw Error(body.error||"دریافت چارت سازمانی انجام نشد.");
      setData(body);
    }catch(err){setError(err instanceof Error?err.message:"دریافت چارت سازمانی انجام نشد.");}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void load();},[load]);

  const parentIdOf=(person:Person)=>{
    const account=data.accounts.find(item=>item.id===person.supervisorUserId);
    return account?.personnelId||"";
  };
  const childrenOf=(id:string)=>data.people.filter(person=>parentIdOf(person)===id);
  const roots=useMemo(()=>{
    const ids=new Set(data.people.map(person=>person.id));
    return data.people.filter(person=>{
      const parent=parentIdOf(person);
      return !parent||!ids.has(parent);
    });
  },[data]);
  const visible=(person:Person):boolean=>{
    const needle=query.trim();
    if(!needle)return true;
    const hay=`${person.fullName} ${person.personnelNo} ${person.jobTitle||""}`;
    if(hay.includes(needle))return true;
    return childrenOf(person.id).some(visible);
  };
  const selected=data.people.find(person=>person.id===selectedId)||null;

  useEffect(()=>{
    if(!selected)return;
    setSupervisorUserId(selected.supervisorUserId||"");
    setGrants(selected.grants.map(grant=>({...grant})));
    setAddRegistrar("");
  },[selectedId,selected?.supervisorUserId,selected?.grants]);

  const selectPerson=(person:Person)=>{
    setSelectedId(person.id);
    setMessage("");
    setError("");
  };
  const toggleGrant=(registrarUserId:string,field:"canRegisterLeave"|"canRegisterOvertime")=>{
    setGrants(current=>current.map(grant=>grant.registrarUserId===registrarUserId?{...grant,[field]:grant[field]?0:1}:grant));
  };
  const addGrant=()=>{
    if(!addRegistrar||grants.some(grant=>grant.registrarUserId===addRegistrar))return;
    const account=data.accounts.find(item=>item.id===addRegistrar);
    if(!account)return;
    setGrants(current=>[...current,{registrarUserId:account.id,name:account.name,canRegisterLeave:1,canRegisterOvertime:1}]);
    setAddRegistrar("");
  };
  const removeGrant=(registrarUserId:string)=>{
    setGrants(current=>current.filter(grant=>grant.registrarUserId!==registrarUserId));
  };
  const save=async()=>{
    if(!selected||!data.permissions.canEdit||saving)return;
    const ownAccount=data.accounts.find(item=>item.personnelId===selected.id);
    if(ownAccount&&supervisorUserId===ownAccount.id){setError("سرپرست نمی‌تواند همان فرد باشد.");return;}
    setSaving(true);setError("");setMessage("");
    try{
      const response=await fetch("/api/payroll?scope=org-chart",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        action:"save-org-node",
        personnelId:selected.id,
        supervisorUserId,
        expectedSupervisorUserId:selected.supervisorUserId||"",
        grants:grants.map(grant=>({registrarUserId:grant.registrarUserId,canRegisterLeave:Boolean(grant.canRegisterLeave),canRegisterOvertime:Boolean(grant.canRegisterOvertime)})),
      })});
      const body=await response.json();
      if(!response.ok)throw Error(body.error||"ذخیرهٔ چارت انجام نشد.");
      setData(body);
      setMessage("جای فرد در درخت و مجوزهای ثبت به‌روز شد.");
    }catch(err){setError(err instanceof Error?err.message:"ذخیرهٔ چارت انجام نشد.");}
    finally{setSaving(false);}
  };

  const renderNode=(person:Person)=>{
    if(!visible(person))return null;
    const kids=childrenOf(person.id);
    const open=expanded[person.id]!==false;
    const isSupervisor=kids.length>0;
    return (
      <li key={person.id}>
        <div className="node" role="treeitem" aria-expanded={isSupervisor?open:undefined} aria-selected={selectedId===person.id}>
          <div className="node-row">
            {isSupervisor&&<button type="button" className="secondary" aria-label={open?"بستن زیردستان":"نمایش زیردستان"} onClick={()=>setExpanded(current=>({...current,[person.id]:!open}))}>{open?"−":"+"}</button>}
            <button type="button" className="person" aria-current={selectedId===person.id?"true":undefined} onClick={()=>selectPerson(person)}>
              <span className="avatar" aria-hidden="true">{initials(person.fullName)}</span>
              <span className="meta"><b>{person.fullName}</b><span>{[person.jobTitle,person.personnelNo&&`کد ${person.personnelNo}`].filter(Boolean).join(" · ")}</span></span>
            </button>
            {isSupervisor&&<span className="role sup">سرپرست</span>}
            {person.grants.length>0&&<span className="grant-tag">ثبت توسط {person.grants.map(grant=>grant.name||grant.registrarUserId).join(" و ")}</span>}
          </div>
          {isSupervisor&&open&&<ul className="kids" role="group">{kids.map(renderNode)}</ul>}
        </div>
      </li>
    );
  };

  const unassigned=data.people.filter(person=>!person.supervisorUserId);

  return (
    <section className="org-chart" aria-labelledby="org-chart-title">
      <header>
        <h1 id="org-chart-title">چارت سازمانی و سرپرستان</h1>
        <p className="hint">جای هر فرد در درخت، سرپرست مستقیم تأیید، و کسانی که می‌توانند برای او مرخصی یا اضافه‌کاری ثبت کنند از همین صفحه ویرایش می‌شود. تأیید نهایی با مدیر است.</p>
        <ul className="legend">
          <li><i className="rep" aria-hidden="true"></i>سرپرست مستقیم (یک نفر برای هر فرد)</li>
          <li><i className="grant" aria-hidden="true"></i>ثبت‌کنندهٔ مجاز (می‌تواند چند نفر باشد)</li>
        </ul>
      </header>
      {loading&&<p role="status">در حال بارگذاری درخت…</p>}
      {error&&<p role="alert">{error}</p>}
      {message&&<p role="status">{message}</p>}
      <div className="workspace">
        <article className="panel">
          <h2>درخت سرپرستان</h2>
          <p className="sub">افزودن و جابه‌جایی با انتخاب سرپرست انجام می‌شود؛ هر فرد فقط یک جای ثابت در درخت دارد.</p>
          <div className="tree-tools">
            <input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="جست‌وجوی نام یا کد پرسنلی" aria-label="جست‌وجوی پرسنل در درخت"/>
          </div>
          <ul className="tree" role="tree" aria-label="چارت سازمانی">{roots.map(renderNode)}</ul>
          <h2>بدون سرپرست</h2>
          <p className="sub">این افراد هنوز در درخت جای نگرفته‌اند.</p>
          <div className="unassigned">
            {unassigned.length?unassigned.filter(visible).map(person=>(
              <button key={person.id} type="button" className="person" aria-current={selectedId===person.id?"true":undefined} onClick={()=>selectPerson(person)}>
                <span className="avatar" aria-hidden="true">{initials(person.fullName)}</span>
                <span className="meta"><b>{person.fullName}</b><span>{person.personnelNo}</span></span>
              </button>
            )):<p className="empty">همه در درخت جای دارند.</p>}
          </div>
        </article>
        <aside className="panel inspector">
          <h2>ویرایش فرد</h2>
          {!selected&&<p className="empty">یک نفر را از درخت یا فهرست بدون سرپرست انتخاب کنید.</p>}
          {selected&&<>
            <p className="sub">{selected.fullName} · کد {selected.personnelNo}</p>
            <label>سرپرست مستقیم
              <select value={supervisorUserId} disabled={!data.permissions.canEdit||saving} onChange={event=>setSupervisorUserId(event.target.value)} aria-label="سرپرست مستقیم">
                <option value="">بدون سرپرست</option>
                {data.accounts.map(account=><option key={account.id} value={account.id} disabled={account.personnelId===selected.id}>{account.name} · {account.role}</option>)}
              </select>
            </label>
            <fieldset className="grants" disabled={!data.permissions.canEdit||saving}>
              <legend>چه کسانی می‌توانند برای این فرد ثبت کنند</legend>
              {grants.length===0&&<p className="empty">هنوز ثبت‌کننده‌ای تعیین نشده است.</p>}
              {grants.map(grant=>(
                <div className="grant-row" key={grant.registrarUserId}>
                  <b>{grant.name||data.accounts.find(item=>item.id===grant.registrarUserId)?.name||grant.registrarUserId}</b>
                  <label><input type="checkbox" checked={Boolean(grant.canRegisterLeave)} onChange={()=>toggleGrant(grant.registrarUserId,"canRegisterLeave")}/> ثبت مرخصی</label>
                  <label><input type="checkbox" checked={Boolean(grant.canRegisterOvertime)} onChange={()=>toggleGrant(grant.registrarUserId,"canRegisterOvertime")}/> ثبت اضافه‌کاری</label>
                  <button type="button" className="secondary" onClick={()=>removeGrant(grant.registrarUserId)}>حذف ثبت‌کننده</button>
                </div>
              ))}
              <label>افزودن ثبت‌کننده
                <select value={addRegistrar} onChange={event=>setAddRegistrar(event.target.value)} aria-label="افزودن ثبت‌کننده">
                  <option value="">انتخاب حساب</option>
                  {data.accounts.filter(account=>!grants.some(grant=>grant.registrarUserId===account.id)).map(account=><option key={account.id} value={account.id}>{account.name}</option>)}
                </select>
              </label>
              <button type="button" className="secondary" disabled={!addRegistrar} onClick={addGrant}>افزودن</button>
            </fieldset>
            {data.permissions.canEdit?<div className="form-actions">
              <button type="button" className="primary" disabled={saving} onClick={()=>void save()}>{saving?"در حال ذخیره…":"ذخیرهٔ تغییرات درخت"}</button>
            </div>:<p className="sub">برای ویرایش درخت به دسترسی ویرایش حقوق و دستمزد نیاز است.</p>}
          </>}
        </aside>
      </div>
    </section>
  );
}

export default OrgChartView;
