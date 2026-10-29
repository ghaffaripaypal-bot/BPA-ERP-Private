'use client';
import {useState} from 'react';
import {chartGroups} from '../lib/report-chart.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import './report-chart.css';
export type ChartPoint={label:string;unit:string;values:unknown[]};
export type TableChart={title:string;series:string[];rows:Record<string,ChartPoint>;basis?:string};
export function ReportChart({title,series,points,basis='همه نتایج فیلتر و جست‌وجوی جدول؛ پیش از صفحه‌بندی'}:{title:string;series:string[];points:ChartPoint[];basis?:string}){
 const [expanded,setExpanded]=useState(false);
 const groups=chartGroups(points) as {unit:string;max:number|null;points:{label:string;values:(number|null)[]}[]}[];
 const fmt=(n:number)=>n.toLocaleString('fa-IR',{maximumFractionDigits:6});
 return <figure className="report-chart" dir="rtl" aria-label={title}>
  <figcaption><strong>{title}</strong><small>{basis}</small></figcaption>
  <div className="report-chart-legend">{series.map((s,i)=><span key={s}><i style={{background:`var(--chart-${i%3})`}}/>{s}</span>)}</div>
  {!points.length&&<p>داده‌ای در این دامنه برای نمودار وجود ندارد.</p>}
  {groups.map(group=><section key={group.unit} className="report-chart-unit" aria-label={`واحد ${group.unit}`}><p>واحد: {group.unit} · مقیاس مستقل: {group.max===null?"نامشخص":`۰ تا ${fmt(group.max)}`}</p>{group.points.map((point,index)=><div key={index} className={`report-chart-point ${!expanded&&index>=12?'report-chart-extra':''}`}><b>{displayDigits(point.label)}</b>{series.map((s,i)=>{const value=point.values[i]??null;return <div className="report-chart-series" key={s}><span>{s}: {value===null?'نامشخص':fmt(value)}</span><div className="report-chart-track" role="img" aria-label={`${displayDigits(point.label)}؛ ${s}: ${value===null?'نامشخص':fmt(value)} ${group.unit}`}>{value!==null&&<i style={{width:`${group.max?value/group.max*100:0}%`,background:`var(--chart-${i%3})`}}/>}</div></div>;})}</div>)}</section>)}
  {groups.some(g=>g.points.length>12)&&<button className="secondary no-print" type="button" onClick={()=>setExpanded(v=>!v)}>{expanded?'نمایش کوتاه نمودار':'نمایش همه ردیف‌های نمودار'} ({fmt(points.length)})</button>}
  {groups.some(g=>g.points.length>12)&&!expanded&&<small className="no-print">۱۲ ردیف نخست هر واحد نمایش داده می‌شود؛ چاپ شامل همه ردیف‌هاست.</small>}
 </figure>;
}
