import {parseReportDate} from './daily-work-report.mjs';

const calendar=new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn',{
 timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',
});
const localDate=seconds=>{
 const parts=Object.fromEntries(calendar.formatToParts(new Date(seconds*1000)).map(p=>[p.type,p.value]));
 return `${parts.year}-${parts.month}-${parts.day}`;
};
// Find the first instant of a Tehran calendar date, even when midnight is
// skipped or an hour repeats. The local date stays ordered across those IANA
// transitions; searching dates avoids guessing an offset or a wall-clock hour.
function dayStart(date){
 const nominal=Date.parse(date+'T00:00:00Z')/1000;
 let low=nominal-36*3600,high=nominal+36*3600;
 while(low<high){const mid=Math.floor((low+high)/2);if(localDate(mid)<date)low=mid+1;else high=mid;}
 return new Date(low*1000).toISOString().replace('T',' ').slice(0,19);
}
/** UTC SQLite bounds [start,end) for a Jalali report day; no source mutation. */
export function reportDayBounds(value){
 const date=parseReportDate(value);
 if(!date)throw Error('تاریخ شمسی معتبر انتخاب کنید.');
 // Advance the calendar date first, not the UTC instant (days can be 23/25h).
 const next=new Date(date+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);
 return {start:dayStart(date),end:dayStart(next.toISOString().slice(0,10))};
}
