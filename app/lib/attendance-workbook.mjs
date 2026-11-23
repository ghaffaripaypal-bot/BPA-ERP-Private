import {latinDigits} from './locale-format.mjs';
import {extractAttendanceBlockIdentity} from './personnel-identity.mjs';
import {isValidJalaliDate} from './production-period.mjs';

const normalize = value => latinDigits(value).trim().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[أإ]/g,'ا').replace(/[\s\u200c\u200e\u200f_:：/()（）-]+/g,'');
const fieldLabels = {
  workDate:['تاریخ','تاریخ کارکرد','تاریخ تردد'],
  personnelName:['نام و نام خانوادگی','نام پرسنل','پرسنل','نام'],
  deviceCode:['شماره پرسنلی','کد پرسنلی','شناسه دستگاه','کد دستگاه','شناسه','کد'],
  weekday:['روز','روز هفته'], status:['وضعیت','وضعیت روز'],
  firstIn:['ورود','اولین ورود','اولین ساعت ورود','ساعت ورود'],
  lastOut:['خروج','آخرین خروج','آخرین ساعت خروج','ساعت خروج'],
  workedMinutes:['کارکرد','مدت کارکرد','مجموع کارکرد','کارکرد کل'],
  overtimeMinutes:['مجموع اضافه کار','جمع اضافه کار','اضافه کار کل','اضافه کار','اضافه کاری'],
  undertimeMinutes:['کسر کار','کسری کار','مجموع کسر کار'],
  delayMinutes:['تاخیر','تاخیر ورود'], earlyLeaveMinutes:['تعجیل','تعجیل خروج','خروج زودهنگام'],
  hourlyLeaveMinutes:['مرخصی ساعتی','مجموع مرخصی ساعتی'],
};
const byLabel = new Map(Object.entries(fieldLabels).flatMap(([field,names])=>names.map(name=>[normalize(name),field])));
const identityFields = new Set(['deviceCode','personnelName','workDate']);

// Older Zaman Pardaz exports identify the report on the person row and print only a date heading at AJ.
const legacyColumns = {workDate:35,weekday:41,status:29,firstIn:27,lastOut:23,workedMinutes:9,overtimeMinutes:2,
  undertimeMinutes:4,delayMinutes:8,earlyLeaveMinutes:6,hourlyLeaveMinutes:1};

function columnLabel(value){
  const raw=String(value??'').trim();
  const units=raw.match(/^(.*?)(?:\s*(?:[(（]|\[)([^()[\]（）]+)[)）\]]|\s+(?:به\s+)?(دقیقه|ساعت))$/u);
  if(!units)return {field:byLabel.get(normalize(raw)),unit:''};
  const field=byLabel.get(normalize(units[1]));
  if(!field)return {};
  const unit=normalize(units[2]??units[3]);
  if(!field.endsWith('Minutes') || !['دقیقه','ساعت','ساعتدقیقه','hhmm'].includes(unit.toLowerCase()))
    throw new Error('واحد ستون حضور شناخته نشد: '+raw);
  return {field,unit};
}

function columnsFor(header,individualRow) {
  const fields = new Map(), units = new Map(), punches = {firstIn:new Map(),lastOut:new Map()};
  const ambiguous = label => {throw new Error('عنوان ستون تکراری یا مبهم در فایل حضور: '+label);};
  header.forEach((value,index)=>{
    const label=normalize(value);
    if(!label)return;
    const numbered=/^(ورود|خروج)([1-9]\d*)$/.exec(label);
    if(numbered){
      const slots=punches[numbered[1]==='ورود'?'firstIn':'lastOut'], n=Number(numbered[2]);
      if(slots.has(n))ambiguous(value);
      slots.set(n,index);
      return;
    }
    const {field,unit}=columnLabel(value);
    if(!field || (individualRow && (field==='deviceCode'||field==='personnelName')))return;
    if(fields.has(field))ambiguous(value);
    fields.set(field,index);
    if(unit)units.set(field,unit);
  });
  if(individualRow && fields.get('workDate')===legacyColumns.workDate && header.filter(value=>normalize(value)).length===1
    && ['پرسنل','نامپرسنل','نامونامخانوادگی'].includes(normalize(individualRow[32])) && normalize(individualRow[45])==='گزارشفردی'){
    return {fields:new Map(Object.entries(legacyColumns)),units,firstIn:[],lastOut:[],legacy:true};
  }
  if(![...fields.keys()].some(key=>!identityFields.has(key)) && !punches.firstIn.size && !punches.lastOut.size)
    throw new Error('ستون‌های کارکرد یا تردد در عنوان جدول حضور شناخته نشدند.');
  const ordered=(slots,direction)=>[...slots].sort(([a],[b])=>direction*(a-b)).map(([,index])=>index);
  return {fields,units,firstIn:ordered(punches.firstIn,1),lastOut:ordered(punches.lastOut,-1),legacy:false};
}

function dateValue(value) {
  const raw=latinDigits(value).trim();
  if(!/^\d{4}[./-]/.test(raw))return '';
  const match=/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/.exec(raw);
  const date=match && [match[1],match[2].padStart(2,'0'),match[3].padStart(2,'0')].join('/');
  if(!date || !isValidJalaliDate(date))throw new Error('تاریخ نامعتبر در فایل حضور: '+raw);
  return date;
}

function timeValue(value,clock,unit){
  const raw=latinDigits(value).trim();
  if(!raw || /^[-–—]+$/.test(raw) || (!clock && raw==='0'))return clock?'':0;
  if(!clock && /^(?:\d+(?:[.٫]\d+)?)$/.test(raw)){
    const number=Number(raw.replace('٫','.'));
    if(unit==='دقیقه'&&Number.isSafeInteger(number))return number;
    if(unit==='ساعت')return Math.round(number*60);
  }
  const match=/^(\d+):([0-5]\d)(?::[0-5]\d)?$/.exec(raw);
  if(!match || unit==='دقیقه' || (clock && Number(match[1])>23))throw new Error('قالب ساعت یا دقیقه در فایل حضور نامعتبر است: '+raw);
  return clock?match[1].padStart(2,'0')+':'+match[2]:Number(match[1])*60+Number(match[2]);
}

function attendanceDay(row,columns,identity,date) {
  const {fields}=columns;
  const result={...identity,workDate:date};
  for(const [key,index] of fields){
    if(identityFields.has(key)||key==='firstIn'||key==='lastOut')continue;
    if(columns.legacy && !String(row[index]??'').trim())continue;
    result[key]=key.endsWith('Minutes') ? timeValue(row[index],false,columns.units.get(key)) : String(row[index]??'').trim();
  }
  for(const field of ['firstIn','lastOut']){
    const summary=fields.has(field)?timeValue(row[fields.get(field)],true):'';
    const punch=columns[field].map(index=>timeValue(row[index],true)).find(Boolean)||'';
    if(summary&&punch&&summary!==punch)throw new Error('خلاصهٔ ساعت ورود یا خروج با ترددهای شماره‌دار همان روز سازگار نیست.');
    if((fields.has(field)||columns[field].length) && (!columns.legacy||summary))result[field]=summary||punch;
  }
  return result;
}

export function parseAttendanceWorkbook(matrix) {
  const rows=[];
  const reports=matrix.flatMap((row,i)=>{
    const labels=row.map(normalize);
    return labels.includes('گزارشفردی') && labels.some(label=>['کدپرسنلی','شمارهپرسنلی','پرسنل','نامپرسنل','نامونامخانوادگی'].includes(label))?[i]:[];
  });
  const ranges=reports.length?reports.map((start,i)=>({start:start+1,end:reports[i+1]??matrix.length,person:matrix[start]})):[{start:0,end:matrix.length,person:null}];
  for(const {start,end,person} of ranges){
    const individual=person?extractAttendanceBlockIdentity([person]):null;
    if(individual&&!individual.deviceCode&&!individual.personnelName)throw new Error('هویت یک گزارش فردی در فایل حضور خوانا نیست.');
    let columns=null;
    const before=rows.length;
    for(let i=start;i<end;i++){
      const row=matrix[i]||[];
      if(row.some(value=>byLabel.get(normalize(value))==='workDate')){
        if(!individual&&!row.some(value=>['deviceCode','personnelName'].includes(byLabel.get(normalize(value)))))continue;
        columns=columnsFor(row,person);
        continue;
      }
      if(!columns)continue;
      const date=dateValue(row[columns.fields.get('workDate')]);
      if(!date)continue;
      const identity=individual||{deviceCode:latinDigits(row[columns.fields.get('deviceCode')]).trim(),personnelName:String(row[columns.fields.get('personnelName')]??'').trim()};
      rows.push(attendanceDay(row,columns,identity,date));
    }
    if(individual && before===rows.length)throw new Error('در یکی از گزارش‌های فردی حضور، جدول و تاریخ روزانه خوانده نشد.');
  }
  if(!rows.length)throw new Error('ساختار فایل حضور‌وغیاب شناخته نشد.');
  return rows;
}
