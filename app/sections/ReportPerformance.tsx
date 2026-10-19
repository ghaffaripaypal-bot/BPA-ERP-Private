'use client';
import {SortableTable} from '../components/SortableTable';

import {displayReportDate} from '../lib/daily-work-report.mjs';
import type {ReportPerformanceData,PerformancePerson,PerformanceMonth} from '../lib/report-performance.mjs';
const number=(n:number)=>n.toLocaleString('fa-IR',{maximumFractionDigits:1});
const average=(value:number|null)=>value===null?'—':`${number(value)}٪`;
const digits=(s:string)=>s.replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
function MonthTable({months}:{months:PerformanceMonth[]}){
 return <section className="dr-months"><h3>میانگین ماهانهٔ شمسی در بازهٔ انتخاب‌شده</h3><div className="table-wrap"><SortableTable className="mobile-card-table dr-performance-table"><thead><tr><th>ماه گزارش</th><th>میانگین امتیاز</th><th>ارسال‌شده</th><th>ارزیابی‌شده</th><th>بدون امتیاز</th></tr></thead><tbody>{months.map(m=><tr key={m.month}><td data-label="ماه گزارش">{digits(m.month)}</td><td data-label="میانگین امتیاز"><b>{average(m.average)}</b>{m.average!==null&&<progress aria-label={`میانگین ماه ${digits(m.month)}`} max={100} value={m.average}/>}</td><td data-label="ارسال‌شده">{number(m.submitted)}</td><td data-label="ارزیابی‌شده">{number(m.rated)}</td><td data-label="بدون امتیاز">{number(m.unrated)}</td></tr>)}</tbody></SortableTable></div></section>;
}
function ScoreTrend({person}:{person:PerformancePerson}){
 const points=person.trend,rated=points.filter(p=>p.score!==null);
 if(!rated.length)return <p className="dr-empty">برای این فرد هنوز امتیازی در این بازه ثبت نشده است.</p>;
 const min=Date.parse(points[0].reportDate),max=Date.parse(points.at(-1)!.reportDate),x=(date:string)=>max===min?320:52+(Date.parse(date)-min)/(max-min)*550,y=(score:number)=>185-score*1.5;
 const segments:string[][]=[[]];for(const p of points){if(p.score===null){if(segments.at(-1)!.length)segments.push([]);}else segments.at(-1)!.push(`${x(p.reportDate)},${y(p.score)}`);}
 return <figure className="dr-trend"><figcaption>روند امتیاز گزارش‌های {person.authorName}</figcaption><svg viewBox="0 0 640 245" role="img" aria-label={`نمودار روند امتیاز ${person.authorName} از صفر تا صد`}><title>امتیاز بر اساس تاریخ گزارش؛ فاصلهٔ روزهای بدون ارزیابی با صفر پر نشده است.</title>{[0,50,100].map(n=><g key={n}><line x1={52} x2={602} y1={y(n)} y2={y(n)} className="dr-chart-grid"/><text x={40} y={y(n)+5} textAnchor="end">{number(n)}</text></g>)}{segments.filter(s=>s.length>1).map((s,i)=><polyline key={i} points={s.join(' ')} className="dr-chart-line"/>)}{rated.map(p=><circle tabIndex={0} key={p.reportDate} cx={x(p.reportDate)} cy={y(p.score!)} r={4} className="dr-chart-point" aria-label={`${displayReportDate(p.reportDate)}: ${average(p.score)}`}><title>{displayReportDate(p.reportDate)} · {average(p.score)}</title></circle>)}<text x={52} y={225} textAnchor="start">{displayReportDate(points[0].reportDate)}</text><text x={602} y={225} textAnchor="end">{points.length>1?displayReportDate(points.at(-1)!.reportDate):''}</text></svg>{rated.length===1&&<p className="dr-hint">یک امتیاز ثبت شده است؛ روند با ثبت ارزیابی‌های بعدی شکل می‌گیرد.</p>}</figure>;
}
export function ReportPerformance({data}:{data:ReportPerformanceData}){
 const totals=data.totals,coverage=totals.submitted?totals.rated/totals.submitted*100:0;
 return <section className="dr-performance" aria-label="گزارش عملکرد امتیازها">
 <p className="dr-notice">بر اساس آخرین امتیاز گزارش‌های ارسال‌شده و مطابق فیلتر بالا. گزارش بدون ارزیابی در میانگین حساب نمی‌شود؛ صفرِ ثبت‌شده حساب می‌شود. آمار ماه‌ها فقط شامل روزهای همین بازه است و امتیازها روی حقوق یا جریمه اثر ندارند.</p>
 <div className="dr-performance-kpis">{[['میانگین امتیاز بازه',average(totals.average)],['گزارش ارسال‌شده',number(totals.submitted)],['گزارش ارزیابی‌شده',number(totals.rated)],['گزارش بدون امتیاز',number(totals.unrated)],['پوشش ارزیابی',`${number(coverage)}٪`]].map(([label,value])=><article className="dr-card" key={label}><small>{label}</small><b>{value}</b></article>)}</div>
 {!!data.invalidDates&&<p role="status" className="dr-notice is-late">تاریخ {number(data.invalidDates)} گزارش نامعتبر است؛ ماه آن‌ها نامشخص نشان داده می‌شود.</p>}
 {!totals.submitted?<p className="dr-card dr-empty">گزارش ارسال‌شده‌ای مطابق این فیلتر وجود ندارد.</p>:<>
 <article className="dr-card"><h2>خلاصهٔ عملکرد هر فرد</h2><div className="table-wrap"><SortableTable className="mobile-card-table dr-performance-table"><thead><tr><th>ردیف</th><th>گزارش‌دهنده</th><th>میانگین امتیاز</th><th>ارسال‌شده</th><th>ارزیابی‌شده</th><th>بدون امتیاز</th></tr></thead><tbody>{data.people.map((p,i)=><tr key={p.userId}><td data-label="ردیف">{number(i+1)}</td><td data-label="گزارش‌دهنده">{p.authorName}</td><td data-label="میانگین امتیاز">{average(p.average)}</td><td data-label="ارسال‌شده">{number(p.submitted)}</td><td data-label="ارزیابی‌شده">{number(p.rated)}</td><td data-label="بدون امتیاز">{number(p.unrated)}</td></tr>)}</tbody></SortableTable></div></article>
 {data.people.map(person=><details className="dr-card dr-person-performance" key={person.userId} open={data.people.length===1}><summary><b>{person.authorName}</b><span>میانگین {average(person.average)} · {number(person.rated)} ارزیابی</span><small>روند و جزئیات ماهانه</small></summary><ScoreTrend person={person}/><MonthTable months={person.months}/></details>)}
 </>}
 </section>;
}
