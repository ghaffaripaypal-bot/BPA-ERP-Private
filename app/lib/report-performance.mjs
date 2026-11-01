import {displayReportDate,validReportDate,parseReportDate,tehranDay} from './daily-work-report.mjs';
const empty=()=>({submitted:0,rated:0,unrated:0,average:null,sum:0,sumLower:0,sumUpper:0,bandRated:0});
const add=(bucket,score,band)=>{bucket.submitted++;if(score===null&&!band)bucket.unrated++;else{bucket.rated++;bucket.sum+=score??0;bucket.sumLower+=band?(band-1)*20:score;bucket.sumUpper+=band?band*20:score;if(band)bucket.bandRated++;}};
const finish=({sum,sumLower,sumUpper,...bucket})=>({...bucket,average:bucket.rated?(sumLower+sumUpper)/(2*bucket.rated):null,averageLower:bucket.rated?Math.round(sumLower/bucket.rated*10)/10:null,averageUpper:bucket.rated?Math.round(sumUpper/bucket.rated*10)/10:null});
export function buildReportPerformance(rows){
 const totals=empty(),people=new Map(),months=new Map(),dateMonths=new Map();let invalidDates=0;
 for(const row of rows){
  const band=Number.isInteger(row.scoreBand)&&row.scoreBand>=1&&row.scoreBand<=5?row.scoreBand:null;
  const score=typeof row.score==='number'&&Number.isInteger(row.score)&&row.score>=0&&row.score<=100?row.score:null;
  const valid=validReportDate(row.reportDate);if(!valid)invalidDates++;
  let month='نامشخص';if(valid){if(!dateMonths.has(row.reportDate))dateMonths.set(row.reportDate,displayReportDate(row.reportDate).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).slice(0,7));month=dateMonths.get(row.reportDate);}
  if(!people.has(row.userId))people.set(row.userId,{...empty(),userId:row.userId,authorName:row.authorName,months:new Map(),trend:[]});
  const person=people.get(row.userId);person.authorName=row.authorName;
  if(!person.months.has(month))person.months.set(month,{...empty(),month});
  if(!months.has(month))months.set(month,{...empty(),month});
  for(const bucket of [totals,person,person.months.get(month),months.get(month)])add(bucket,score,band);
  if(valid)person.trend.push({reportDate:row.reportDate,score:band?null:score,scoreBand:band,scoreLower:band?(band-1)*20:score,scoreUpper:band?band*20:score});
 }
 const monthly=map=>[...map.values()].sort((a,b)=>a.month.localeCompare(b.month)).map(finish);
 return {totals:finish(totals),invalidDates,monthly:monthly(months),people:[...people.values()].map(person=>({...finish(person),months:monthly(person.months),trend:person.trend.sort((a,b)=>a.reportDate.localeCompare(b.reportDate))})).sort((a,b)=>a.authorName.localeCompare(b.authorName,'fa')||a.userId.localeCompare(b.userId))};
}

// All thresholds and sorting use the unrounded mean. Rounding is presentation only.
export function validPerformanceThresholds(low,high){return typeof low==='number'&&typeof high==='number'&&Number.isFinite(low)&&Number.isFinite(high)&&low>=0&&high<=100&&low<high;}
export function performanceColor(value,low=60,high=80){return value===null||!Number.isFinite(value)?'unknown':value<low?'red':value<high?'amber':'green';}
export function performanceDateRange(period,now=new Date()){
 if(!['this_month','last_month','last3months'].includes(period))return {from:'',to:''};
 const [year,month]=displayReportDate(tehranDay(now)).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).split('/').map(Number);
 const start=(offset)=>{const index=year*12+month-1+offset,y=Math.floor(index/12),m=index%12+1;return parseReportDate(`${y}/${String(m).padStart(2,'0')}/01`);};
 const end=new Date(start(period==='last_month'?0:1)+'T12:00:00Z');end.setUTCDate(end.getUTCDate()-1);
 return {from:start(period==='last_month'?-1:period==='last3months'?-2:0),to:end.toISOString().slice(0,10)};
}
