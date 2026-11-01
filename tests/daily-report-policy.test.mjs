import test from 'node:test';
import assert from 'node:assert/strict';
import {createDailyReportPolicy, dailyReportPolicy} from '../app/lib/daily-report-policy.mjs';
import {reportDeadline, reportDutyStatus, reportDutyLabels, dailyReminderMessage} from '../app/lib/daily-work-report.mjs';

test('FIN08 approved penalty rule has canonical Rial values and explicit two-unit explanatory text',()=>{
 assert.equal(dailyReportPolicy.penalty.currency,'IRR');
 assert.equal(dailyReportPolicy.penalty.firstRial,2000000);
 assert.equal(dailyReportPolicy.penalty.stepRial,1000000);
 assert.match(dailyReportPolicy.penalty.label,/۲٬۰۰۰٬۰۰۰ ریال.*۲۰۰٬۰۰۰ تومان/);
 assert.match(dailyReportPolicy.penalty.label,/۱٬۰۰۰٬۰۰۰ ریال.*۱۰۰٬۰۰۰ تومان/);
 assert.equal(Object.isFrozen(dailyReportPolicy.penalty),true);
});
test('approved Tehran cutoff is shared by deadline, rule and reminder text',()=>{
 assert.equal(dailyReportPolicy.cutoff,'20:00');
 assert.equal(reportDeadline('2026-10-06'),dailyReportPolicy.deadline('2026-10-06'));
 assert.match(reportDutyLabels.due,/۲۰:۰۰/);
 assert.match(dailyReminderMessage('آزمون','2026-10-06'),/۲۰:۰۰/);
});
test('alternate source cutoff changes deadline, rule and manager notice together',()=>{
 const policy=createDailyReportPolicy('19:30');
 assert.equal(policy.deadline('2026-10-06'),'2026-10-06T16:00:00.000Z');
 assert.match(policy.dueLabel,/۱۹:۳۰/);assert.match(policy.managerNoticeTitle,/۱۹:۳۰/);
 const duty={isRequired:1,deadlineAt:policy.deadline('2026-10-06')};
 assert.equal(reportDutyStatus(duty,{status:'submitted',submittedAt:'2026-10-06T16:00:00.000Z'}),'on-time');
 assert.equal(reportDutyStatus(duty,{status:'submitted',submittedAt:'2026-10-06T16:00:01.000Z'}),'late');
});
test('exact 19:59:59 20:00:00 20:00:01 Tehran boundaries retain inclusive cutoff',()=>{
 const duty={isRequired:1,deadlineAt:reportDeadline('2026-10-06')};
 for(const [time,status,missing] of [['19:59:59','on-time','due'],['20:00:00','on-time','due'],['20:00:01','late','missing']]){
  const now=new Date(`2026-10-06T${time}+03:30`);
  assert.equal(reportDutyStatus(duty,{status:'submitted',submittedAt:now.toISOString()}),status);
  assert.equal(reportDutyStatus(duty,null,now),missing);
 }
});
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as calendar from '../app/lib/factory-work-calendar.mjs';
test('changing the source policy reaches actual reminder, rule and calculation consumers',()=>{
 const policy=createDailyReportPolicy('19:30');
 const source=ts.transpileModule(readFileSync(new URL('../app/lib/daily-work-report.mjs',import.meta.url),'utf8'),{compilerOptions:{allowJs:true,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const module={exports:{}};
 vm.runInNewContext(source,{module,exports:module.exports,Date,Intl,Error,require:id=>{
  if(id==='./daily-report-policy.mjs')return {dailyReportPolicy:policy};
  if(id==='./factory-work-calendar.mjs')return calendar;
  throw Error('Unexpected import '+id);
 }});
 const helpers=module.exports;
 assert.equal(helpers.reportDeadline('2026-10-06'),'2026-10-06T16:00:00.000Z');
 assert.match(helpers.reportDutyLabels.due,/۱۹:۳۰/);
 assert.match(helpers.dailyReminderMessage('آزمون','2026-10-06'),/۱۹:۳۰/);
 assert.match(helpers.dailyReportPolicy.managerNoticeTitle,/۱۹:۳۰/);
 // Explicit stored historical workday deadlines are returned unchanged.
 const snapshot={isRequired:1,deadlineAt:'2026-10-06T16:30:00.000Z'};
 assert.equal(helpers.effectiveReportDuty('usr-a','2026-10-06',snapshot),snapshot);
});
test('invalid cutoff fails closed',()=>{
 for(const time of ['24:00','20:60','8:00','20:00:00',''])assert.throws(()=>createDailyReportPolicy(time));
});
