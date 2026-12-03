'use client';
import {useCallback,useEffect,useMemo,useState} from "react";
import "./org-chart.css";
import {OrgChartPersonnelLinks} from "./OrgChartPersonnelLinks";
import {OrgChartSubordinates} from "./OrgChartSubordinates";
import {OrgChartPublication,type ApprovedChart} from "./OrgChartPublication";

type Grant={registrarUserId?:string;name?:string;canRegisterLeave:number;canRegisterOvertime:number};
type Person={id:string;personnelNo:string;fullName:string;department?:string;jobTitle?:string;supervisorUserId?:string;supervisorName?:string;grants:Grant[]};
type Account={id:string;name:string;role:string;personnelId?:string};
type Position={id:string;title:string;department?:string;parentId:string;isFinalApprover:number;holders:Person[]};
type Tree={positions:Position[];people:Person[];accounts:Account[];unassigned:Person[];permissions:{canEdit:boolean}};

const initials=(name:string)=>name.replace(/[\s\u200c]+/g," ").trim().split(" ").slice(0,2).map(part=>part[0]||"").join("")||"—";
const emptyTree=():Tree=>({positions:[],people:[],accounts:[],unassigned:[],permissions:{canEdit:false}});

export function OrgChartView(){
  const [data,setData]=useState<Tree>(emptyTree());
  const [publishedChart,setPublishedChart]=useState<ApprovedChart|null>(null);
  const [canPublishChart,setCanPublishChart]=useState(false);
  const [showOperational,setShowOperational]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [query,setQuery]=useState("");
  const [selectedId,setSelectedId]=useState("");
  const [title,setTitle]=useState("");
  const [parentId,setParentId]=useState("");
  const [isFinalApprover,setIsFinalApprover]=useState(false);
  const [holderIds,setHolderIds]=useState<string[]>([]);
  const [addHolder,setAddHolder]=useState("");
  const [grantsByPerson,setGrantsByPerson]=useState<Record<string,Grant[]>>({});
  const [addRegistrar,setAddRegistrar]=useState("");
  const [grantPersonId,setGrantPersonId]=useState("");
  const [saving,setSaving]=useState(false);
  const [expanded,setExpanded]=useState<Record<string,boolean>>({});

  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{
      const response=await fetch("/api/payroll?scope=org-chart",{cache:"no-store"});
      const body=await response.json();
      if(!response.ok)throw Error(body.error||"دریافت چارت سازمانی انجام نشد.");
      setPublishedChart(body.publishedChart||null);setCanPublishChart(Boolean(body.canPublishChart));
      setData({...emptyTree(),...body,positions:body.positions||[],people:body.people||[],unassigned:body.unassigned||[]});
    }catch(err){setError(err instanceof Error?err.message:"دریافت چارت سازمانی انجام نشد.");}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void load();},[load]);

  const positions=data.positions;
  const childrenOf=(id:string)=>positions.filter(position=>position.parentId===id);
  const roots=useMemo(()=>{
    const ids=new Set(positions.map(position=>position.id));
    return positions.filter(position=>!position.parentId||!ids.has(position.parentId));
  },[positions]);
  const visible=(position:Position):boolean=>{
    const needle=query.trim();
    if(!needle)return true;
    const hay=`${position.title} ${position.holders.map(person=>`${person.fullName} ${person.personnelNo} ${person.jobTitle||""}`).join(" ")}`;
    if(hay.includes(needle))return true;
    return childrenOf(position.id).some(visible);
  };
  const selected=positions.find(position=>position.id===selectedId)||null;

  useEffect(()=>{
    if(!selected)return;
    setTitle(selected.title||"");
    setParentId(selected.parentId||"");
    setIsFinalApprover(Boolean(selected.isFinalApprover));
    setHolderIds(selected.holders.map(person=>person.id));
    setAddHolder("");
    setAddRegistrar("");
    const next:Record<string,Grant[]>= {};
    for(const person of selected.holders)next[person.id]=person.grants.map(grant=>({...grant}));
    setGrantsByPerson(next);
    setGrantPersonId(selected.holders[0]?.id||"");
  },[selectedId,selected]);

  const selectPosition=(position:Position)=>{
    setSelectedId(position.id);
    setMessage("");
    setError("");
  };
  const toggleGrant=(personnelId:string,registrarUserId:string,field:"canRegisterLeave"|"canRegisterOvertime")=>{
    setGrantsByPerson(current=>{
      const list=(current[personnelId]||[]).map(grant=>grant.registrarUserId===registrarUserId?{...grant,[field]:grant[field]?0:1}:grant);
      return {...current,[personnelId]:list};
    });
  };
  const addGrant=()=>{
    if(!grantPersonId||!addRegistrar)return;
    if((grantsByPerson[grantPersonId]||[]).some(grant=>grant.registrarUserId===addRegistrar))return;
    const account=data.accounts.find(item=>item.id===addRegistrar);
    if(!account)return;
    setGrantsByPerson(current=>({...current,[grantPersonId]:[...(current[grantPersonId]||[]),{registrarUserId:account.id,name:account.name,canRegisterLeave:1,canRegisterOvertime:1}]}));
    setAddRegistrar("");
  };
  const removeGrant=(personnelId:string,registrarUserId:string)=>{
    setGrantsByPerson(current=>({...current,[personnelId]:(current[personnelId]||[]).filter(grant=>grant.registrarUserId!==registrarUserId)}));
  };
  const addHolderToPosition=()=>{
    if(!addHolder||holderIds.includes(addHolder))return;
    setHolderIds(current=>[...current,addHolder]);
    const person=data.people.find(item=>item.id===addHolder);
    if(person){
      setGrantsByPerson(current=>({...current,[person.id]:person.grants.map(grant=>({...grant}))}));
      setGrantPersonId(person.id);
    }
    setAddHolder("");
  };
  const removeHolder=(personnelId:string)=>{
    setHolderIds(current=>current.filter(id=>id!==personnelId));
    if(grantPersonId===personnelId)setGrantPersonId("");
  };
  const save=async()=>{
    if(!selected||!data.permissions.canEdit||saving)return;
    if(holderIds.includes(data.people.find(person=>positions.find(item=>item.id===parentId)?.holders.some(holder=>holder.id===person.id)&&person.id===holderIds[0])?.id||"")){
      /* parent occupant may also be listed only if they are not the only meaning of self-supervision; server validates cycles */
    }
    setSaving(true);setError("");setMessage("");
    try{
      const grants=holderIds.flatMap(personnelId=>(grantsByPerson[personnelId]||[]).map(grant=>({
        personnelId,
        registrarUserId:grant.registrarUserId,
        canRegisterLeave:Boolean(grant.canRegisterLeave),
        canRegisterOvertime:Boolean(grant.canRegisterOvertime),
      })));
      const response=await fetch("/api/payroll?scope=org-chart",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        action:"save-org-position",
        positionId:selected.id,
        title,
        parentId,
        isFinalApprover,
        holderIds,
        expectedParentId:selected.parentId||"",
        expectedHolderIds:selected.holders.map(person=>person.id),
        grants,
      })});
      const body=await response.json();
      if(!response.ok)throw Error(body.error||"ذخیرهٔ چارت انجام نشد.");
      setData({...emptyTree(),...body,positions:body.positions||[],people:body.people||[],unassigned:body.unassigned||[]});
      setMessage("سِمت، متصدیان و مجوزهای ثبت به‌روز شد.");
    }catch(err){setError(err instanceof Error?err.message:"ذخیرهٔ چارت انجام نشد.");}
    finally{setSaving(false);}
  };
  const createPosition=async()=>{
    if(!data.permissions.canEdit||saving)return;
    setSaving(true);setError("");setMessage("");
    try{
      const response=await fetch("/api/payroll?scope=org-chart",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        action:"save-org-position",
        title:"سِمت جدید",
        parentId:selectedId||"",
        isFinalApprover:false,
        holderIds:[],
      })});
      const body=await response.json();
      if(!response.ok)throw Error(body.error||"افزودن سِمت انجام نشد.");
      setData({...emptyTree(),...body,positions:body.positions||[],people:body.people||[],unassigned:body.unassigned||[]});
      if(body.savedPositionId)setSelectedId(body.savedPositionId);
      setMessage("سِمت جدید اضافه شد. عنوان و متصدی را تنظیم کنید.");
    }catch(err){setError(err instanceof Error?err.message:"افزودن سِمت انجام نشد.");}
    finally{setSaving(false);}
  };
  const archive=async()=>{
    if(!selected||!data.permissions.canEdit||saving)return;
    setSaving(true);setError("");setMessage("");
    try{
      const response=await fetch("/api/payroll?scope=org-chart",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        action:"archive-org-position",
        positionId:selected.id,
      })});
      const body=await response.json();
      if(!response.ok)throw Error(body.error||"بایگانی سِمت انجام نشد.");
      setData({...emptyTree(),...body,positions:body.positions||[],people:body.people||[],unassigned:body.unassigned||[]});
      setSelectedId("");
      setMessage("سِمت خالی بایگانی شد.");
    }catch(err){setError(err instanceof Error?err.message:"بایگانی سِمت انجام نشد.");}
    finally{setSaving(false);}
  };

  const renderNode=(position:Position)=>{
    if(!visible(position))return null;
    const kids=childrenOf(position.id);
    const open=expanded[position.id]!==false;
    const isSupervisor=kids.length>0;
    const vacant=!position.holders.length;
    return (
      <li key={position.id}>
        <div className={`node${vacant?" vacant":""}`} role="treeitem" aria-expanded={isSupervisor?open:undefined} aria-selected={selectedId===position.id}>
          <div className="node-row">
            {isSupervisor&&<button type="button" className="secondary" aria-label={open?"بستن زیردستان":"نمایش زیردستان"} onClick={()=>setExpanded(current=>({...current,[position.id]:!open}))}>{open?"−":"+"}</button>}
            <button type="button" className="person" aria-current={selectedId===position.id?"true":undefined} onClick={()=>selectPosition(position)}>
              <span className="avatar" aria-hidden="true">{vacant?"—":initials(position.holders[0].fullName)}</span>
              <span className="meta">
                <b>{position.title}</b>
                <span>{position.holders.length?position.holders.map(person=>person.fullName).join("، "):"بدون متصدی"}</span>
              </span>
            </button>
            {position.isFinalApprover? <span className="role mgr">تأیید نهایی</span>:null}
            {isSupervisor&&<span className="role sup">سرپرست</span>}
          </div>
          {isSupervisor&&open&&<ul className="kids" role="group">{kids.map(renderNode)}</ul>}
        </div>
      </li>
    );
  };

  const grantPerson=data.people.find(person=>person.id===grantPersonId)||null;
  const availablePeople=data.people.filter(person=>!holderIds.includes(person.id));

  return (
    <section className="org-chart" aria-labelledby="org-chart-title">
      <header>
        <h1 id="org-chart-title">چارت سازمانی و سِمت‌ها</h1>
        {canPublishChart&&<OrgChartPersonnelLinks onSaved={(accountId,personnelId)=>{
          setData(current=>({...current,accounts:current.accounts.map(account=>account.id===accountId?{...account,personnelId}:account)}));
          window.dispatchEvent(new Event('bpa-org-chart-updated'));
        }}/>}
        <OrgChartPublication published={publishedChart} canPublish={canPublishChart} canEdit={data.permissions.canEdit}
          candidates={[...data.people.map(person=>({key:'person:'+person.id,name:person.fullName})),...data.accounts.filter(account=>!account.personnelId).map(account=>({key:'account:'+account.id,name:account.name+' (حساب کاربری)'}))]}
          onPublished={chart=>{setPublishedChart(chart);window.dispatchEvent(new Event('bpa-org-chart-updated'));}}/>
        {publishedChart&&<button type="button" aria-expanded={showOperational} onClick={()=>setShowOperational(current=>!current)}>سِمت‌های عملیاتی و اختیار ثبت</button>}
        {(!publishedChart||showOperational)&&<>
        <ul className="legend">
          <li><i className="rep" aria-hidden="true"></i>سِمت سرپرست (مافوق)</li>
          <li><i className="mgr-dot" aria-hidden="true"></i>سِمت تأیید نهایی (مدیر)</li>
          <li><i className="grant" aria-hidden="true"></i>ثبت‌کنندهٔ مجاز روی فرد (می‌تواند چند نفر باشد)</li>
        </ul></>}
      </header>
      {loading&&<p role="status">در حال بارگذاری درخت…</p>}
      {error&&<p role="alert">{error}</p>}
      {message&&<p role="status">{message}</p>}
      {(!publishedChart||showOperational)&&<div className="workspace">
        <article className="panel">
          <h2>درخت سِمت‌ها</h2>
          <p className="sub">هر سِمت یک جای ثابت در درخت دارد و می‌تواند چند متصدی داشته باشد.</p>
          <div className="tree-tools">
            <input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="جست‌وجوی سِمت، نام یا کد پرسنلی" aria-label="جست‌وجوی سِمت یا پرسنل در درخت"/>
            {data.permissions.canEdit&&<button type="button" className="secondary" disabled={saving} onClick={()=>void createPosition()}>افزودن سِمت</button>}
          </div>
          <ul className="tree" role="tree" aria-label="چارت سازمانی">{roots.map(renderNode)}</ul>
          <h2>بدون سِمت</h2>
          <p className="sub">این افراد هنوز به هیچ سِمتی گمارده نشده‌اند.</p>
          <div className="unassigned">
            {data.unassigned.length?data.unassigned.filter(person=>{
              const needle=query.trim();
              if(!needle)return true;
              return `${person.fullName} ${person.personnelNo} ${person.jobTitle||""}`.includes(needle);
            }).map(person=>(
              <span key={person.id} className="person static">
                <span className="avatar" aria-hidden="true">{initials(person.fullName)}</span>
                <span className="meta"><b>{person.fullName}</b><span>{person.personnelNo}</span></span>
              </span>
            )):<p className="empty">همه به سِمتی گمارده شده‌اند.</p>}
          </div>
        </article>
        <aside className="panel inspector">
          <h2>{data.permissions.canEdit?"ویرایش سِمت":"جزئیات سِمت"}</h2>
          {!selected&&<p className="empty">یک سِمت را از درخت انتخاب کنید.</p>}
          {selected&&<>
            <OrgChartSubordinates selectedId={selected.id} positions={positions.map(position=>({...position,names:position.holders.map(person=>person.fullName)}))}/>
            <label>عنوان سِمت
              <input value={title} disabled={!data.permissions.canEdit||saving} onChange={event=>setTitle(event.target.value)} aria-label="عنوان سِمت"/>
            </label>
            <label>سِمت مافوق
              <select value={parentId} disabled={!data.permissions.canEdit||saving} onChange={event=>setParentId(event.target.value)} aria-label="سِمت مافوق">
                <option value="">بدون مافوق</option>
                {positions.filter(position=>position.id!==selected.id).map(position=>(
                  <option key={position.id} value={position.id}>{position.title}{position.holders.length?` · ${position.holders.map(person=>person.fullName).join("، ")}`:""}</option>
                ))}
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={isFinalApprover} disabled={!data.permissions.canEdit||saving} onChange={event=>setIsFinalApprover(event.target.checked)}/>
              این سِمت تأیید نهایی (مدیر) است
            </label>
            <fieldset className="grants" disabled={!data.permissions.canEdit||saving}>
              <legend>متصدیان این سِمت</legend>
              {holderIds.length===0&&<p className="empty">هنوز متصدی‌ای تعیین نشده است.</p>}
              {holderIds.map(id=>{
                const person=data.people.find(item=>item.id===id);
                return (
                  <div className="grant-row" key={id}>
                    <b>{person?.fullName||id}</b>
                    <span className="sub">کد {person?.personnelNo||"—"}</span>
                    <button type="button" className="secondary" onClick={()=>removeHolder(id)}>حذف متصدی</button>
                  </div>
                );
              })}
              <label>افزودن متصدی
                <select value={addHolder} onChange={event=>setAddHolder(event.target.value)} aria-label="افزودن متصدی">
                  <option value="">انتخاب پرسنل</option>
                  {availablePeople.map(person=><option key={person.id} value={person.id}>{person.fullName} · {person.personnelNo}</option>)}
                </select>
              </label>
              <button type="button" className="secondary" disabled={!addHolder} onClick={addHolderToPosition}>افزودن متصدی</button>
            </fieldset>
            {data.permissions.canEdit?<fieldset className="grants" disabled={saving||holderIds.length===0}>
              <legend>چه کسانی می‌توانند برای این افراد ثبت کنند</legend>
              <label>فرد
                <select value={grantPersonId} onChange={event=>setGrantPersonId(event.target.value)} aria-label="انتخاب فرد برای مجوز ثبت">
                  <option value="">انتخاب متصدی</option>
                  {holderIds.map(id=>{
                    const person=data.people.find(item=>item.id===id);
                    return <option key={id} value={id}>{person?.fullName||id}</option>;
                  })}
                </select>
              </label>
              {grantPerson&&(grantsByPerson[grantPerson.id]||[]).length===0&&<p className="empty">هنوز ثبت‌کننده‌ای تعیین نشده است.</p>}
              {grantPerson&&(grantsByPerson[grantPerson.id]||[]).filter((g):g is Grant & {registrarUserId:string}=>Boolean(g.registrarUserId)).map(grant=>(
                <div className="grant-row" key={grant.registrarUserId}>
                  <b>{grant.name||data.accounts.find(item=>item.id===grant.registrarUserId)?.name||grant.registrarUserId}</b>
                  <label><input type="checkbox" checked={Boolean(grant.canRegisterLeave)} onChange={()=>toggleGrant(grantPerson.id,grant.registrarUserId,"canRegisterLeave")}/> ثبت مرخصی</label>
                  <label><input type="checkbox" checked={Boolean(grant.canRegisterOvertime)} onChange={()=>toggleGrant(grantPerson.id,grant.registrarUserId,"canRegisterOvertime")}/> ثبت اضافه‌کاری</label>
                  <button type="button" className="secondary" onClick={()=>removeGrant(grantPerson.id,grant.registrarUserId)}>حذف ثبت‌کننده</button>
                </div>
              ))}
              <label>افزودن ثبت‌کننده
                <select value={addRegistrar} onChange={event=>setAddRegistrar(event.target.value)} aria-label="افزودن ثبت‌کننده">
                  <option value="">انتخاب حساب</option>
                  {data.accounts.filter(account=>!(grantsByPerson[grantPersonId]||[]).some(grant=>grant.registrarUserId===account.id)).map(account=><option key={account.id} value={account.id}>{account.name}</option>)}
                </select>
              </label>
              <button type="button" className="secondary" disabled={!addRegistrar||!grantPersonId} onClick={addGrant}>افزودن</button>
            </fieldset>:<section aria-label="ثبت‌کنندگان فعلی">
              {selected.holders.map(person=><div key={person.id}><b>{person.fullName}</b>
                {person.grants.length?<ul>{person.grants.map((grant,index)=><li key={index}>{grant.name} · {[grant.canRegisterLeave?"مرخصی":"",grant.canRegisterOvertime?"اضافه‌کاری":""].filter(Boolean).join(" و ")}</li>)}</ul>:<p>ثبت‌کننده‌ای تعیین نشده است.</p>}
              </div>)}
            </section>}
            {data.permissions.canEdit?<div className="form-actions">
              <button type="button" className="primary" disabled={saving} onClick={()=>void save()}>{saving?"در حال ذخیره…":"ذخیرهٔ تغییرات درخت"}</button>
              <button type="button" className="secondary" disabled={saving||holderIds.length>0} onClick={()=>void archive()}>بایگانی سِمت خالی</button>
            </div>:<p className="sub">برای ویرایش درخت به مجوز ویرایش چارت سازمانی نیاز است.</p>}
          </>}
        </aside>
      </div>}
    </section>
  );
}

export default OrgChartView;
