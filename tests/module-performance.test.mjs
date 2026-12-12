import test from 'node:test';
import assert from 'node:assert/strict';
import {modulePerformance} from '../app/lib/module-performance.mjs';
import {productLaborRecords} from '../app/lib/module-labor.mjs';

const solo={
  id:'a', operatorName:'الف', operatorPersonnelId:'A', workDate:'1405/09/01',
  startTime:'08:00', endTime:'10:00', actualMinutes:120, downtimeMinutes:0,
  performanceState:'approved', healthyCount:220, performanceMinPerHour:100, performanceMaxPerHour:100
};
const shift={laborShiftStart:'07:00',laborShiftEnd:'17:00',laborShiftBreak:90};
const measures=x=>[x.eligibleMinutes,x.positiveMinutes,x.negativeMinutes,x.netMinutes,x.efficiency];

test('verified individual day and month use recorded standards and time weights, independent of splitting',()=>{
  const long={...solo,id:'b',startTime:'10:00',endTime:'16:00',actualMinutes:360,healthyCount:108,performanceMinPerHour:20,performanceMaxPerHour:20};
  const {days,months,rows}=modulePerformance([solo,long]);
  assert.deepEqual(rows.map(measures),[[120,12,0,12,110],[360,0,36,-36,90]]);
  assert.deepEqual(measures(days[0]),[480,12,36,-24,95]);
  assert.deepEqual(measures(months[0]),measures(days[0]));
  const half={...long,actualMinutes:180,healthyCount:54};
  const split=modulePerformance([solo,{...half,endTime:'13:00'},{...half,id:'c',startTime:'13:00'}]);
  assert.deepEqual(measures(split.days[0]),measures(days[0]));
});

test('inside inclusive band is neutral, outside uses nearest boundary, no rounding per row',()=>{
  const calc=healthyCount=>modulePerformance([{...solo,performanceMinPerHour:120,performanceMaxPerHour:130,healthyCount}]).days[0];
  assert.deepEqual([228,240,250,260,273].map(n=>calc(n).netMinutes),[-6,0,0,0,6]);
  assert.ok(Math.abs(calc(261).positiveMinutes-60/130)<1e-10);
  assert.deepEqual(measures(calc(0)),[120,0,120,-120,0]);
});

test('monthly efficiency is weighted by approved effective minutes, midnight belongs to the source date',()=>{
  const first={...solo,workDate:'۱۴۰۵/۹/۲۹',healthyCount:240};
  const second={...solo,id:'b',workDate:'1405/09/30',startTime:'17:00',endTime:'01:00',actualMinutes:480,healthyCount:640};
  const third={...solo,id:'c',workDate:'1405/10/01'};
  const {days,months}=modulePerformance([first,second,third]);
  assert.deepEqual(days.map(d=>d.efficiency).sort((a,b)=>a-b),[80,110,120]);
  assert.deepEqual(measures(months.find(m=>m.period==='1405/09')),[600,24,96,-72,88]);
  assert.equal(months.find(m=>m.period==='1405/10').eligibleMinutes,120);
});

test('daily break and coverage calculated once before product/status filters, no second downtime deduction',()=>{
  const a={...solo,...shift,startTime:'07:00',endTime:'12:00',actualMinutes:300,healthyCount:510,performanceMinPerHour:120,performanceMaxPerHour:130};
  const b={...a,id:'b',startTime:'12:00',endTime:'17:00',performanceState:'pending_supervisor'};
  const {days,rows}=modulePerformance([a,b]);
  assert.deepEqual(rows.map(r=>[r.recordedMinutes,r.breakMinutes,r.minutes,r.result]),[[300,45,255,'داخل بازه'],[300,45,255,'داخل بازه']]);
  assert.deepEqual(measures(days[0]),[255,0,0,0,100]);
  assert.equal(days[0].pendingMinutes,255);
  const filtered=modulePerformance([a,b],{include:row=>row===a}).days[0];
  assert.deepEqual([filtered.minutes,filtered.referenceMinutes,filtered.gapMinutes],[255,510,0]);
  const partial=modulePerformance([{...a,downtimeMinutes:20,actualMinutes:280}]).days[0];
  assert.deepEqual([partial.recordedMinutes,partial.breakMinutes,partial.minutes,partial.gapMinutes],[280,42,238,272]);
  const overtime=modulePerformance([{...a,endTime:'18:00',actualMinutes:660}]).days[0];
  assert.deepEqual([overtime.minutes,overtime.gapMinutes],[570,0]);
  assert.equal(a.actualMinutes,300);
});

test('overlap excludes both decisions before filtering and counts excess gross time once',()=>{
  const b={...solo,id:'b',startTime:'09:00',endTime:'11:00'};
  const {days,rows}=modulePerformance([solo,b]);
  assert.deepEqual([days[0].recordedMinutes,days[0].overlapMinutes,days[0].gapMinutes],[240,60,null]);
  assert.ok(rows.every(r=>r.reason.includes('هم‌پوشانی')&&r.overlapMinutes===60));
  assert.deepEqual(measures(days[0]),[0,0,0,0,null]);
  assert.equal(modulePerformance([solo,b],{include:row=>row===solo}).days[0].efficiency,null);
  assert.equal(modulePerformance([solo,b,{...b,id:'c'}]).days[0].overlapMinutes,180);
});

test('overnight helper and the next month solo record are checked together before month filtering',()=>{
  const overnight={...solo,id:'night',workDate:'1405/09/30',operatorPersonnelId:'B',startTime:'23:00',endTime:'01:00',
    helpers:[{verifiedPersonnelId:'A',name:'الف',startTime:'00:00',endTime:'01:00',actualMinutes:60,downtimeMinutes:0}]};
  const next={...solo,workDate:'1405/10/01',startTime:'00:30',endTime:'02:30'};
  const {rows}=modulePerformance([overnight,next],{person:'id:A'});
  assert.deepEqual(rows.map(r=>[r.overlapMinutes,r.eligibleMinutes,r.output]),[[30,0,null],[30,0,220]]);
});

test('unknowns, bad timing, absent rate, helpers, returns and non-production never score',()=>{
  for(const other of [{operatorPersonnelId:null},{workDate:'1405/09/31'},{startTime:''},{actualMinutes:50},{actualMinutes:null},
    {performanceState:'returned'},{performanceState:'pending_supervisor'},{performanceMinPerHour:0},{performanceMaxPerHour:90},
    {performanceMaxPerHour:Infinity},{healthyCount:null},{activityType:'support'},{helpers:[{name:'ب',actualMinutes:2}]}]){
    const {rows}=modulePerformance([{...solo,...other}]);
    assert.ok(rows.every(r=>r.reason&&r.efficiency===null&&r.eligibleMinutes===0),JSON.stringify(other));
  }
  const old=modulePerformance([{...solo,performanceMaxPerHour:0}]).days[0];
  assert.equal(old.unratedMinutes,120);
  const repairs=modulePerformance([{...solo,repairedCount:7,repairPendingCount:11,wasteRows:[{count:5}],returnedCount:8}]);
  assert.equal(repairs.rows[0].output,220);
});

test('same id across names stays together, namesakes and unknowns stay apart, cancelled and replayed records do not count',()=>{
  const renamed={...solo,id:'b',operatorName:'نام گذشته',workDate:'1405/09/02'};
  const unknown={...solo,id:'legacy',operatorPersonnelId:null,operatorUserId:'A'};
  const records=[solo,solo,renamed,{...solo,id:'c',operatorPersonnelId:'B'},unknown,{...unknown,id:'legacy2'},
    {...solo,id:'d',cancellation:{status:'cancelled'}}];
  const {months}=modulePerformance(records);
  assert.equal(months.length,4);
  assert.equal(months.find(m=>m.personnelId==='A').eligibleMinutes,240);
  assert.equal(modulePerformance(records,{person:'unknown'}).months.length,2);
  assert.equal(modulePerformance(records,{person:'id:B'}).rows.length,1);
});

test('fractional shares of a whole daily break cannot generate false positive or negative minutes after a split',()=>{
  const whole={...solo,...shift,endTime:'09:40',actualMinutes:100,healthyCount:170,performanceMinPerHour:120,performanceMaxPerHour:120};
  const half={...whole,actualMinutes:50,healthyCount:85};
  const split=[{...half,endTime:'08:50'},{...half,id:'b',startTime:'08:50'}];
  const {days,rows}=modulePerformance(split);
  assert.deepEqual(measures(days[0]),measures(modulePerformance([whole]).days[0]));
  assert.deepEqual(rows.map(x=>[x.breakMinutes,x.minutes,x.result]),[[7.5,42.5,'داخل بازه'],[7.5,42.5,'داخل بازه']]);
  assert.equal(modulePerformance(split,{include:r=>r.id==='b'}).days[0].minutes,42.5);
  for(const actualMinutes of [61,62,123]){
    const endTime=actualMinutes===123?'10:03':'09:0'+(actualMinutes-60);
    const [r]=modulePerformance([{...solo,actualMinutes,endTime,healthyCount:actualMinutes*2,performanceMinPerHour:120,performanceMaxPerHour:120}]).rows;
    assert.deepEqual([r.minimum,r.maximum,r.result,r.netMinutes],[actualMinutes*2,actualMinutes*2,'داخل بازه',0]);
  }
});

test('missing time propagates into affected aggregates and absent dates never produce a blank period or score',()=>{
  for(const actualMinutes of [null,undefined,-10,0,Infinity,1.5]){
    const missing={...solo,id:'bad',startTime:'11:00',endTime:'12:00',actualMinutes,performanceState:'pending_supervisor'};
    const {days,months}=modulePerformance([missing,solo]);
    for(const g of [days[0],months[0]]){
      assert.deepEqual([g.recordedMinutes,g.minutes,g.breakMinutes,g.pendingMinutes,g.gapMinutes],[null,null,null,null,null]);
      assert.equal(g.eligibleMinutes,120);
    }
  }
  const invalid=modulePerformance([{...solo,workDate:''}]);
  for(const g of [...invalid.days,...invalid.months])assert.deepEqual([g.period,g.efficiency],['تاریخ نامشخص',null]);
  const legacy=modulePerformance([{...solo,...shift,operatorPersonnelId:null,operatorUserId:'A'}]);
  assert.deepEqual([legacy.days[0].minutes,legacy.days[0].referenceMinutes,legacy.days[0].efficiency],[120,null,null]);
});

test('explicit rest already in downtime reduces only the remaining daily allowance, without affecting helpers',()=>{
  const all={...solo,...shift,startTime:'07:00',endTime:'17:00',actualMinutes:510,downtimeMinutes:90,downtimeReason:'استراحت'};
  assert.equal(productLaborRecords([all])[0].actualMinutes,510);
  assert.deepEqual(modulePerformance([all]).days.map(r=>[r.minutes,r.breakMinutes,r.gapMinutes]),[[510,0,0]]);
  const a={...all,endTime:'12:00',actualMinutes:270,downtimeMinutes:30};
  const b={...all,id:'b',startTime:'12:00',actualMinutes:300,downtimeMinutes:0,downtimeReason:''};
  assert.equal(productLaborRecords([a,b]).reduce((sum,r)=>sum+r.actualMinutes,0),510);
  assert.deepEqual(modulePerformance([a,b]).days.map(r=>[r.minutes,r.breakMinutes,r.gapMinutes]),[[510,60,0]]);
  const team={...all,helpers:[{verifiedPersonnelId:'B',actualMinutes:510,downtimeMinutes:90}]};
  assert.equal(productLaborRecords([team])[0].helpers[0].actualMinutes,433);
  const extra={...all,downtimeMinutes:120,actualMinutes:480};
  assert.equal(productLaborRecords([extra])[0].actualMinutes,480);
});

test('one unknown helper can be selected without assigning the other participants’ minutes',()=>{
  const legacy={...solo,operatorPersonnelId:null,helpers:[
    {name:'همنام',actualMinutes:30,startTime:'08:00',endTime:'08:30'},
    {name:'همنام',actualMinutes:45,startTime:'08:00',endTime:'08:45'},
  ]};
  const select=records=>modulePerformance(records,{person:'unknown',include:(r,index)=>r.id===legacy.id && index===2});
  const other={...solo,id:'other'};
  for(const records of [[legacy,other],[other,legacy]]){
    const {rows,months}=select(records);
    assert.deepEqual(rows.map(r=>[r.role,r.minutes,r.output]),[['کمکی',45,null]]);
    assert.deepEqual(months.map(m=>[m.minutes,m.efficiency]),[[45,null]]);
  }
});
