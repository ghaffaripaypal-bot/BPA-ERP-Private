import test from 'node:test';
import assert from 'node:assert/strict';
import * as p from '../app/lib/report-performance.mjs';
test('approved midpoint weights individual reports equally and leaves unknowns and zero honest',()=>{
 const rows=[{userId:'a',authorName:'الف',reportDate:'2026-10-24',score:100},{userId:'a',authorName:'الف',reportDate:'2026-10-23',score:60,scoreBand:3},{userId:'a',authorName:'الف',reportDate:'2026-09-22',score:0},{userId:'a',authorName:'الف',reportDate:'invalid',score:null}];
 const copy=structuredClone(rows),out=p.buildReportPerformance(rows);assert.equal(out.totals.average,50);assert.equal(out.totals.averageLower,46.7);assert.equal(out.totals.averageUpper,53.3);assert.equal(out.totals.unrated,1);assert.equal(out.invalidDates,1);assert.deepEqual(rows,copy);assert.equal(out.people[0].months.find(m=>m.month==='1405/08').average,75);assert.equal(p.buildReportPerformance([]).totals.average,null);
});
test('Tehran Jalali presets cross midnight, month and year boundaries independent of host timezone',()=>{
 assert.deepEqual(p.performanceDateRange('this_month',new Date('2026-10-22T20:29:59Z')),{from:'2026-09-23',to:'2026-10-22'});
 assert.deepEqual(p.performanceDateRange('this_month',new Date('2026-10-22T20:30:00Z')),{from:'2026-10-23',to:'2026-11-21'});
 assert.deepEqual(p.performanceDateRange('last_month',new Date('2026-10-29')),{from:'2026-09-23',to:'2026-10-22'});
 assert.deepEqual(p.performanceDateRange('last3months',new Date('2026-10-29')),{from:'2026-08-23',to:'2026-11-21'});
 assert.deepEqual(p.performanceDateRange('last_month',new Date('2026-03-21T09:00:00Z')),{from:'2026-02-20',to:'2026-03-20'});
});
test('display thresholds validate boundaries and never color unknown grades',()=>{
 assert.equal(p.validPerformanceThresholds(60,80),true);for(const values of [[80,60],[60,60],[-1,80],[60,101],[NaN,80],['',80]])assert.equal(p.validPerformanceThresholds(...values),false);
 for(const [value,color] of [[null,'unknown'],[0,'red'],[59.9,'red'],[60,'amber'],[79.9,'amber'],[80,'green'],[100,'green']])assert.equal(p.performanceColor(value,60,80),color);
});

test('threshold classification and sorting retain unrounded mean near 80',()=>{
 const rows=Array.from({length:1001},(_,i)=>({userId:'a',authorName:'الف',reportDate:'2026-10-23',score:i===0?79:80}));const mean=p.buildReportPerformance(rows).totals.average;assert.ok(mean<80);assert.equal(p.performanceColor(mean), 'amber');
});

