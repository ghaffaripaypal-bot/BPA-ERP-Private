'use client';
import {useState} from 'react';
import {chartGroups} from '../lib/report-chart.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import './report-chart.css';
export type ChartPoint={label:string;unit:string;values:unknown[];signed?:boolean[]};
export type TableChart={title:string;series:string[];rows:Record<string,ChartPoint>;basis?:string};
export function ReportChart({title,series,points,basis='همه نتایج فیلتر و جست‌وجوی جدول؛ پیش از صفحه‌بندی'}:{title:string;series:string[];points:ChartPoint[];basis?:string}){
 const [expanded,setExpanded]=useState(false);
 const groups=chartGroups(points) as {unit:string;min:number|null;max:number|null;points:{label:string;values:(number|null)[]}[]}[];
 const fmt=(n:number)=>n.toLocaleString('fa-IR',{maximumFractionDigits:6});
 return <figure className="report-chart" dir="rtl" aria-label={title}>
  <figcaption><strong>{title}</strong><small>{basis}</small></figcaption>
  <div className="report-chart-legend">{series.map((s,i)=><span key={s}><i style={{background:`var(--chart-${i%3})`}}/>{s}</span>)}</div>
  {!points.length&&<p>داده‌ای در این دامنه برای نمودار وجود ندارد.</p>}
  {groups.map(group=>{
   const min=group.min??0,max=group.max??0,signed=min<0,span=max-min,zero=span?-min/span*100:0;
   return <section key={group.unit} className="report-chart-unit" aria-label={`واحد ${group.unit}`}>
    <p>واحد: {group.unit} · مقیاس مستقل: {group.max===null?"نامشخص":`${fmt(min)} تا ${fmt(max)}`}</p>
    {group.points.map((point,index)=><div key={index} className={`report-chart-point ${!expanded&&index>=12?'report-chart-extra':''}`}>
     <b>{displayDigits(point.label)}</b>
     {series.map((s,i)=>{
      const value=point.values[i]??null;
      return <div className="report-chart-series" key={s}>
       <span>{s}: {value===null?'نامشخص':fmt(value)}</span>
       <div className={`report-chart-track${signed?' report-chart-signed':''}`} role="img" aria-label={`${displayDigits(point.label)}؛ ${s}: ${value===null?'نامشخص':fmt(value)} ${group.unit}`}>
        {signed&&<span className="report-chart-zero" style={{left:`${zero}%`}}/>}
        {value!==null&&<i style={{width:`${span?Math.abs(value)/span*100:0}%`,...(signed?{left:`${(Math.min(value,0)-min)/span*100}%`}:{}),background:`var(--chart-${i%3})`}}/>}
       </div>
      </div>;
     })}
    </div>)}
   </section>;
  })}
  {groups.some(g=>g.points.length>12)&&<button className="secondary no-print" type="button" onClick={()=>setExpanded(v=>!v)}>{expanded?'نمایش کوتاه نمودار':'نمایش همه ردیف‌های نمودار'} ({fmt(points.length)})</button>}
  {groups.some(g=>g.points.length>12)&&!expanded&&<small className="no-print">۱۲ ردیف نخست هر واحد نمایش داده می‌شود؛ چاپ شامل همه ردیف‌هاست.</small>}
 </figure>;
}
