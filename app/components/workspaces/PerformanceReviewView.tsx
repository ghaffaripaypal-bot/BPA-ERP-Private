"use client";
import {useCallback,useEffect,useRef,useState} from 'react';
import {DailyWorkReports} from '../../sections/DailyWorkReports';
import {requestWorkspaceChange} from '../../lib/form-context.mjs';
import {pushAppLocation,observeAppLocation} from '../../lib/app-history.mjs';
import type {FactoryUser,ModuleRecord} from './WorkspaceTypes';
import {JalaliDatePicker} from './WorkspaceShared';
import {ProductionPerformanceReviewView} from './ProductionPerformanceReviewView';

export function PerformanceReviewView({
  records,currentUser,onChanged,focusRecordId="",
}: {records:ModuleRecord[];currentUser:FactoryUser;onChanged:()=>Promise<void>;focusRecordId?:string}) {
  const readTab=useCallback(()=>focusRecordId?'production':typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('performanceTab')==='production'?'production':'reports',[focusRecordId]);
  const [tab,setTab]=useState(readTab),workspace=useRef<HTMLElement>(null);
  useEffect(()=>{const restore=()=>setTab(readTab());return observeAppLocation(restore);},[readTab]);
  useEffect(()=>{if(focusRecordId)setTab('production');},[focusRecordId]);
  const changeTab=(next:string)=>{void requestWorkspaceChange(workspace.current,()=>{const url=new URL(window.location.href);url.searchParams.set('performanceTab',next);if(pushAppLocation(window.history.state,'',url.href))setTab(next);});};
  if(currentUser.id!=='usr-milad-zamani')return <ProductionPerformanceReviewView focusRecordId={focusRecordId} records={records} currentUser={currentUser} onChanged={onChanged}/>;
  return <section ref={workspace}><nav className="section-tabs" aria-label="بخش‌های عملکرد پرسنل">
    <button type="button" className={tab==='reports'?'active':''} aria-pressed={tab==='reports'} onClick={()=>changeTab('reports')}>آرشیو ارزیابی گزارش‌های روزانه</button>
    <button type="button" className={tab==='production'?'active':''} aria-pressed={tab==='production'} onClick={()=>changeTab('production')}>راندمان تولید و مونتاژ</button>
  </nav><div hidden={tab!=='reports'}><DailyWorkReports user={currentUser} DatePicker={JalaliDatePicker} performanceOnly/></div>{tab==='production'&&<ProductionPerformanceReviewView focusRecordId={focusRecordId} records={records} currentUser={currentUser} onChanged={onChanged}/>}</section>;
}
