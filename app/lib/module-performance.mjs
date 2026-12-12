import {performanceReviewState} from './assembly-performance-review.mjs';
import {reportDate} from './management-report-filters.mjs';
import {parseReportDate} from './daily-work-report.mjs';
import {performanceParticipants, productLaborRecords, time} from './module-labor.mjs';
import {chartNumber} from './report-chart.mjs';

const unknownDate='تاریخ نامشخص';
const verified=id=>typeof id==='string'?id.trim():'';
const measured=value=>Number.isSafeInteger(value) && value>0 ? value : null;
// Strip floating-point dust at inclusive limits without rounding the score.
const near=(x,y)=>Math.abs(x-y)<=8*Number.EPSILON*Math.max(1,Math.abs(x),Math.abs(y));
const stable=x=>x!==null && near(x,Math.round(x)) ? Math.round(x) : x;
const duration=(start,end)=>start===null || end===null ? 0 : (end-start+1440)%1440;
const identity=r=>r.personnelId ? ['id',r.personnelId] : ['unknown',r.key];
const groupKey=(r,period)=>JSON.stringify([period,...identity(r)]);
const shiftReference=row=>{
  const span=duration(time(row.laborShiftStart),time(row.laborShiftEnd));
  const rest=row.laborShiftBreak;
  return Number.isInteger(rest) && rest>=0 && rest<span ? span-rest : null;
};

// Keep a record on its declared work date. Only its clock interval is split
// at midnight to check collisions with another date (even another month).
function addInterval(events,r,source){
  const start=time(source.startTime), end=time(source.endTime);
  const elapsed=duration(start,end);
  const downtime=source.downtimeMinutes??0;
  r.validTime=r.recordedMinutes!==null && Number.isSafeInteger(downtime) && downtime>=0 &&
    r.recordedMinutes+downtime===elapsed;
  if(!elapsed || !r.personnelId || !r.day)return;
  const next=()=>reportDate(new Date(Date.parse(parseReportDate(r.day))+86400000));
  const afterMidnight=r.role==='کمکی' && start<time(r.row.startTime) && time(r.row.endTime)<time(r.row.startTime);
  const add=(date,from,to)=>{
    if(to<=from)return;
    const key=groupKey(r,date);
    if(!events.has(key))events.set(key,[]);
    events.get(key).push({at:from,r,start:true},{at:to,r,start:false});
  };
  add(afterMidnight?next():r.day,start,end>start?end:1440);
  if(end<start)add(next(),0,end);
}

// A collision affects every participant in that interval. The excess is
// counted once for each additional record, even when three or more overlap.
// Downtime has a duration but no location, so do not guess which task ran.
function markOverlaps(events){
  for(const list of events.values()){
    const active=new Set();
    let previous=0;
    for(const {at,r,start} of list.sort((a,b)=>a.at-b.at)){
      if(at>previous && active.size>1){
        let first=true;
        for(const entry of active){
          entry.overlapMinutes+=at-previous;
          if(!first)entry.excess+=at-previous;
          first=false;
        }
      }
      if(start)active.add(r);
      else active.delete(r);
      previous=at;
    }
  }
}

function finish(r){
  for(const field of fields)r[field]=stable(r[field]);
  r.netMinutes=near(r.positiveMinutes,r.negativeMinutes) ? 0 : r.positiveMinutes-r.negativeMinutes;
  r.efficiency=r.eligibleMinutes ? (r.eligibleMinutes+r.netMinutes)*100/r.eligibleMinutes : null;
  return r;
}

function evaluate(r){
  const min=chartNumber(r.row.performanceMinPerHour), max=chartNumber(r.row.performanceMaxPerHour);
  const rated=!r.support && !r.team && min>0 && max>=min;
  r.state=rated ? performanceReviewState(r.row) : 'not_applicable';
  const reasons=[];
  if(r.team || r.support)reasons.push(r.result);
  else if(!rated){
    r.minimum=r.maximum=null;
    r.result=min || max ? 'بازهٔ ساعتی نامعتبر' : 'بدون استاندارد';
    reasons.push(r.result);
  }else if(!Number.isSafeInteger(r.output)){
    r.result='خروجی سالم نامشخص';
    reasons.push(r.result);
  }
  if(rated && r.minutes===null)r.result='زمان نامشخص';
  if(rated && r.minutes!==null && Number.isSafeInteger(r.output)){
    r.minimum=stable(r.minimum);
    r.maximum=stable(r.maximum);
    r.result=r.output<r.minimum?'کمتر از حداقل':r.output>r.maximum?'بالاتر از حداکثر':'داخل بازه';
  }
  if(!r.personnelId)reasons.push('هویت نامشخص');
  if(!r.day)reasons.push('تاریخ نامعتبر');
  if(!r.validTime || !(r.minutes>0))reasons.push('زمان نامشخص یا ناسازگار');
  if(r.overlapMinutes)reasons.push('هم‌پوشانی زمان ثبت');
  if(rated && r.state!=='approved')reasons.push(r.state==='returned'?'برگشت برای بررسی':'در انتظار تأیید');
  r.reason=reasons.join('، ');
  r.pendingMinutes=r.state==='pending_supervisor' ? r.minutes : 0;
  r.unratedMinutes=!r.team && !r.support && !rated ? r.minutes : 0;
  r.eligibleMinutes=r.reason ? 0 : r.minutes;
  // Evaluate the stored band only. A healthy unit already includes repairs.
  r.positiveMinutes=r.eligibleMinutes && r.output>r.maximum ? r.output*60/max-r.minutes : 0;
  r.negativeMinutes=r.eligibleMinutes && r.output<r.minimum ? r.minutes-r.output*60/min : 0;
  return finish(r);
}

const fields=['recordedMinutes','breakMinutes','minutes','eligibleMinutes','pendingMinutes','unratedMinutes','positiveMinutes','negativeMinutes'];
function summarize(rows,coverage,monthly=false){
  const groups=new Map();
  for(const r of rows){
    const period=monthly ? (r.period===unknownDate ? unknownDate : r.period.slice(0,7)) : r.day||unknownDate;
    const key=groupKey(r,period);
    if(!groups.has(key)){
      const day=monthly?null:coverage.get(groupKey(r,r.day));
      groups.set(key,{key,period,name:r.name,personnelId:r.personnelId,count:0,
        referenceMinutes:day?day.referenceMinutes:0,gapMinutes:day?day.gapMinutes:0,
        overlapMinutes:day?day.overlapMinutes:0});
    }
    const group=groups.get(key);
    group.count+=monthly?r.count:1;
    for(const field of fields)group[field]=group[field]===null || r[field]===null ? null : (group[field]??0)+r[field];
    if(monthly){
      group.overlapMinutes+=r.overlapMinutes;
      for(const field of ['referenceMinutes','gapMinutes']){
        group[field]=group[field]===null || r[field]===null ? null : group[field]+r[field];
      }
    }
  }
  return [...groups.values()].map(finish).sort((a,b)=>b.period.localeCompare(a.period)||a.name.localeCompare(b.name,'fa'));
}

// Filter only after computing the full person's day. A product, supervisor
// state or date selection must not erase a break share or hide a collision.
export function modulePerformance(records,{person='',include=()=>true}={}){
  const latest=new Map();
  for(const row of records){
    const previous=latest.get(row.id);
    if(!previous || (row.revision??0)>(previous.revision??0) || row.cancellation?.status==='cancelled')latest.set(row.id,row);
  }
  const active=[...latest.values()].filter(r=>r.cancellation?.status!=='cancelled');
  // Legacy account IDs are not evidence of a personnel link.
  const projected=productLaborRecords(active.map(row=>({...row,workDate:reportDate(row.workDate),
    actualMinutes:measured(row.actualMinutes),operatorPersonnelId:verified(row.operatorPersonnelId),operatorUserId:'',
    helpers:(row.helpers||[]).map(h=>({...h,actualMinutes:measured(h.actualMinutes),
      verifiedPersonnelId:verified(h.verifiedPersonnelId),personnelId:''}))})),{fractionalShares:true});
  const events=new Map(), coverage=new Map();
  const all=projected.flatMap((effective,index)=>{
    const row=active[index];
    return performanceParticipants([effective]).map((p,i)=>{
      const source=i?row.helpers[i-1]:row;
      const personnelId=verified(i?source.verifiedPersonnelId:row.operatorPersonnelId);
      const recordedMinutes=measured(source.actualMinutes);
      const r={...p,row,personnelId,participantIndex:i,day:effective.workDate,recordedMinutes,
        breakMinutes:recordedMinutes===null?null:recordedMinutes-p.minutes,overlapMinutes:0,excess:0};
      addInterval(events,r,source);
      return r;
    });
  });
  markOverlaps(events);
  for(const r of all){
    const key=groupKey(r,r.day);
    const referenceMinutes=r.day && r.personnelId ? shiftReference(r.row) : null;
    const day=coverage.get(key)??{referenceMinutes,gapMinutes:referenceMinutes,overlapMinutes:0};
    if(day.referenceMinutes!==referenceMinutes)day.referenceMinutes=null;
    day.overlapMinutes+=r.excess;
    day.gapMinutes=day.referenceMinutes===null || day.gapMinutes===null || r.overlapMinutes || !r.validTime ?
      null : Math.max(0,stable(day.gapMinutes-r.minutes));
    coverage.set(key,day);
  }
  const rows=all.filter(r=>(!person || (r.personnelId?'id:'+r.personnelId:'unknown')===person) && include(r.row,r.participantIndex)).map(evaluate);
  const days=summarize(rows,coverage);
  return {rows,days,months:summarize(days,coverage,true)};
}
