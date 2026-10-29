"use client";
import {useId} from 'react';
import {scopeProgress} from '../lib/report-plan-scope-client.mjs';

const number=(value:number)=>value.toLocaleString('fa-IR',{maximumFractionDigits:15});

/** Shared report/PPC/progress presentation; raw achievement remains independent of bar width. */
export function ProductionAchievement({target,produced,complete=true}:{target:number|null;produced:number|null;complete?:boolean}){
 const tooltipId=useId(),progress=scopeProgress(target,produced,complete);
 if(!progress)return <span className="scope-progress-unknown">نامشخص</span>;
 const tooltip=`هدف: ${number(target!)}؛ تولید: ${number(produced!)}؛ تحقق دقیق: ${number(progress.exactPercent)}٪`;
 return <span className="scope-progress" tabIndex={0} aria-describedby={tooltipId}>
  <span className="scope-progress-value">{number(progress.percent)}٪</span>
  {progress.surplusPercent>0&&<span className="scope-surplus-badge">مازاد <bdi dir="ltr">+{number(progress.surplusPercent)}٪</bdi></span>}
  <span className="scope-progress-track" role="progressbar" aria-label="تحقق برنامه" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.visualPercent} aria-valuetext={tooltip}><span className="scope-progress-fill" style={{width:`${progress.visualPercent}%`}}/></span>
  <span id={tooltipId} role="tooltip" className="scope-progress-tooltip">{tooltip}</span>
 </span>;
}
