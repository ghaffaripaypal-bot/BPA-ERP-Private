import {injectionClipByCode,matchesInjectionClip} from './injection-clip-identities.mjs';

// Approved corrected washing worksheet + owner's 30 Mehr printing/laser and
// valve rulings. Exact existing master codes only; no broad silicone exemption.
export const processingRuleVersion='owner-14050903-v2';
export const processingSource={file:'لیست شستشو قطعات اصلاح شده.xlsx',sheet:'برنامه ی اصلاح شده',ownerDate:'1405/07/30'};
const rules=new Map();
const step=(water,minutes,frequency,method)=>({water,minutes,frequency,method});
const set=(codes,row,mode,steps=[],condition='')=>{for(const code of codes.split(' '))rules.set(code,{code,sourceRow:row,wash:{mode,steps,condition},print:false,laser:false});};
set('ES016',4,'exempt');set('ES017',5,'exempt');
set('ES024',6,'conditional',[step('RO3',null,null,'آبکشی بدون التراسونیک')],'deburred');
set('ES011 ES012',7,'required',[step('RO3',15,80,'بدون محلول')]);
set('ES013',8,'required',[step('RO3',30,80,'صابون مایع')]);
set('ES005 ES006 ES007 ES026 ES027 ES028 ES031',9,'required',[step('RO3',20,null,'با محلول؛ مرحله اول'),step('RO3',20,null,'با محلول؛ مرحله دوم')]);
set('ES001 ES002 ES003 ES004 ES009 ES014 ES015 ES018 ES019 ES020 ES021 ES022 ES023',10,'required',[step('RO3',null,null,'آبکشی بدون التراسونیک')]);
set('ES-B031',11,'required',[step('RO3',30,80,'بدون محلول')]);
set('ES029',12,'conditional',[step('RO3',30,null,'صابون مایع')],'unprinted');
set('ET023 ET024 ET025',13,'required',[step('RO2',5,40,'با محلول؛ مرحله اول'),step('RO3',8,40,'با محلول؛ مرحله دوم')]);
set('ET007',14,'exempt');
set('ET008 ET009 ET010',15,'conditional',[step('RO3',30,80,'با محلول یا صابون مایع')],'deburred');
set('ET051 ET052',16,'required',[step('RO3',30,80,'بدون محلول')]);
set('ET053',17,'exempt');
set('ET004 ET005',18,'required',[step('RO3',30,80,'با محلول')]);
set('ET018',19,'exempt');
set('ET035',20,'exempt');
rules.get('ET035').wash.reason='طبق تأیید مدیر، سیلیکون ناخنی شست‌وشو ندارد.';
set('ET046 ET047 ET048',21,'conditional',[step('RO2',30,80,'مرحله اول'),step('RO3',30,80,'مرحله دوم')],'nonInjected');
set('ET019 ET020 ET022 ET030',22,'required',[step('RO2',20,80,'بدون محلول')]);
set('ET001 ET002 ET003',23,'required',[step('RO3',20,60,'با محلول')]);
set('EC004 EC005 EC006',24,'exempt');set('EC007 EC008 EC009',25,'exempt');
set('EC010 EC011 EC012',27,'required',[step('RO3',30,null,'بدون محلول')]);
set('EC016 EC017 EC018 ET056 ET057 ET058 EP045',12,'exempt');
set('ET032 ET033 ET034 ET036 ET037 ET038 ET049 ET078',20,'exempt');
for(const code of ['ET032','ET033','ET034','ET036','ET037','ET038','ET049','ET078'])rules.get(code).wash.reason='معافیت ولو طبق اعلام مدیر دربارهٔ نتیجه آزمایش؛ سوابق قبلی محفوظ';
for(const code of ['ET014','ET015','ET050','ET028','ET043','ET045','ES016','ES017','ES008']){if(!rules.has(code))rules.set(code,{code,wash:{mode:'not_specified',steps:[],condition:''},print:false,laser:false});rules.get(code).print=true;}
for(const code of ['ES021','ES009'])rules.get(code).laser=true;
export const processingRules=[...rules.values()];
export function processingRule(code,catalogItemId=''){
 const clip=injectionClipByCode(code);
 if(clip&&matchesInjectionClip(clip,{id:catalogItemId,code}))
  return {code,sourceRow:26,wash:{mode:'exempt',steps:[],condition:''},print:false,laser:false};
 return rules.get(String(code).toUpperCase())||{code,wash:{mode:'not_specified',steps:[],condition:''},print:false,laser:false};
}
export function requiredProcessing(code,context={},catalogItemId=''){
 const rule=processingRule(code,catalogItemId),stages=[];let wash=rule.wash.mode==='required';
 if(rule.wash.mode==='conditional'){
  if(rule.wash.condition==='deburred'){if(typeof context.deburred!=='boolean')throw Error('انجام یا عدم انجام پلیسه‌گیری را مشخص کنید.');wash=context.deburred;}
  if(rule.wash.condition==='nonInjected'){if(typeof context.injected!=='boolean')throw Error('تزریقی بودن هولدر را مشخص کنید.');wash=!context.injected;}
  if(rule.wash.condition==='unprinted'){if(typeof context.printed!=='boolean')throw Error('چاپدار بودن تایوک را مشخص کنید.');wash=!context.printed;}
 }
 if(wash)stages.push('wash');if(rule.print)stages.push('print');if(rule.laser)stages.push('laser');return stages;
}
