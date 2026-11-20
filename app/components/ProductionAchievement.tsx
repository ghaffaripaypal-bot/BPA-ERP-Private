"use client";
import {useId} from 'react';
import {scopeProgress} from '../lib/report-plan-scope-client.mjs';

const number=(value:number)=>value.toLocaleString('fa-IR',{maximumFractionDigits:15});

/** Shared report/PPC/progress presentation; raw achievement remains independent of bar width. */
export function ProductionAchievement({target,produced,complete=true}:{target:number|null;produced:number|null;complete?:boolean}){
 const tooltipId=useId(),progress=scopeProgress(target,produced,complete);
 if(!progress)return <span className="scope-progress-unknown">نامشخص</span>;
 const hasSurplus=produced!>target!,surplus=progress.surplusPercent||Number(((produced!-target!)/target!*100).toPrecision(15));
 const tooltip=`هدف: ${number(target!)}؛ تولید: ${number(produced!)}؛ تحقق دقیق: ${number(progress.exactPercent)}٪`;
 // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard-focusable element that exposes its tooltip via aria-describedby
 return <span className="scope-progress" tabIndex={0} aria-describedby={tooltipId}>
  <span className="scope-progress-value">{number(progress.percent)}٪</span>
  {hasSurplus&&<span className="scope-surplus-badge" role="status" aria-label="هشدار: تولید از هدف برنامه بیشتر است">مازاد <bdi dir="ltr">+{number(surplus)}٪</bdi></span>}
  <span className="scope-progress-track" role="progressbar" aria-label="تحقق برنامه" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.visualPercent} aria-valuetext={tooltip}><span className="scope-progress-fill" style={{width:`${progress.visualPercent}%`}}/></span>
  <span id={tooltipId} role="tooltip" className="scope-progress-tooltip">{tooltip}</span>
 </span>;
}
