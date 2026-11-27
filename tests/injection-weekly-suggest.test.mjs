import assert from 'node:assert/strict';
import test from 'node:test';
import {buildWeeklyInjectionSuggestion, validateWeeklyInjectionSelection, weeklyInjectionDays} from '../app/lib/injection-weekly-suggest.mjs';

const week = weeklyInjectionDays('1405/09/07', '1405/09/06');
const standard = (machineCode, moldCode, removeMinutes, setupMinutes) =>
  ({machineCode, moldCode, removeMinutes, setupMinutes, revision: 1});
const rate = (machineCode, moldCode) => ({
  machineCode, moldCode, cycleSeconds: 30, cavities: 4, goodPerShot: 4, kgPerShot: 0.02,
  evidenceDate: '1405/08/30', colorName: '',
});
const demand = (partId, moldCode, options = {}) => ({
  sourceOrderId: 'O1', sourceCatalogItemId: partId, expectedBomRevisionId: 'B1', expectedShortage: 5000,
  orderCode: 'دستور اول', partName: partId, materialName: 'ماده نمونه',
  availableCount: 5000, materialBudgetKg: 50, coverage: [],
  rates: [rate('دستگاه ۱', moldCode)],
  ...options,
});
const input = (demands, extras = {}) => ({
  week, demands,
  mounted: [{machineCode:'دستگاه ۱',moldCode:'A'},{machineCode:'دستگاه ۲',moldCode:'C'}],
  standards: [standard('دستگاه ۱', 'A', 12, 25), standard('دستگاه ۱', 'B', 14, 18), standard('دستگاه ۲', 'B', 16, 20), standard('دستگاه ۲', 'C', 10, 25)],
  commitments: [],
  ...extras,
});

test('starts on Saturday, includes only Saturday to Wednesday and keeps elapsed days out', () => {
  assert.deepEqual(week.days.map(day => day.date), ['1405/09/07','1405/09/08','1405/09/09','1405/09/10','1405/09/11']);
  assert.equal(week.weekEnd, '1405/09/13');
  assert.deepEqual(weeklyInjectionDays('1405/09/10', '1405/09/10').days.map(day=>day.availableMinutes),[0,0,0,0,540]);
  assert.throws(() => weeklyInjectionDays('1405/13/07','1405/09/06'), /تاریخ/);
});

test('needs 30 minutes for removing A and setting up B, and keeps B mounted on the next day', () => {
  const {rows,held} = buildWeeklyInjectionSuggestion(input([demand('قطعه','B')]));
  assert.deepEqual(rows.map(r => [r.startDate,r.targetCount,r.setupMinutes,r.estimatedMinutes,r.materialKg]), [
    ['1405/09/07', 4080, 30, 540, 20.4],
    ['1405/09/08', 920, 0, 115, 4.6],
  ]);
  assert.deepEqual(held,[]);
});

test('withholds unknown material, initial mold, and exact matched rate without inventing time', () => {
  const {rows,held} = buildWeeklyInjectionSuggestion(input([
    demand('ردیف ماده','B',{materialBudgetKg:null}),
    demand('ردیف نرخ','B',{rates:[]}),
    demand('ردیف قالب','B'),
  ], {mounted:[]}));
  assert.equal(rows.length,0);
  assert.deepEqual(held.map(r=>r.reasonCode),['material-unknown','rate-unknown','initial-mold-unknown']);
});

test('skips committed device and same physical mold, and applies the allocated material ceiling', () => {
  const fd = demand('قطعه','B',{rates:[rate('دستگاه ۱','B'),rate('دستگاه ۲','B')],materialBudgetKg:1});
  const {rows,held} = buildWeeklyInjectionSuggestion(input([fd],{
    commitments:[{machineCode:'دستگاه ۲',moldCode:'B',startDate:'1405/09/07',endDate:'1405/09/07'}],
  }));
  assert.deepEqual(rows.map(r=>[r.startDate,r.targetCount,r.materialKg]),[['1405/09/08',200,1]]);
  assert.deepEqual(held.map(r=>[r.quantity,r.reasonCode]),[[4800,'material-shortage']]);
});

test('holds a mold mounted on another machine until a witnessed change frees it', () => {
  const {rows,held} = buildWeeklyInjectionSuggestion(input([demand('قطعه','B')],{
    mounted:[{machineCode:'دستگاه ۱',moldCode:'A'},{machineCode:'دستگاه ۲',moldCode:'B'}],
  }));
  assert.equal(rows.length,0);
  assert.equal(held[0].reasonCode,'mold-on-other-device');
});

test('edits are re-scheduled before save and reject exceeded stock, missing settings, and overbooking', () => {
  const context=input([demand('قطعه','B',{rates:[rate('دستگاه ۱','B'),rate('دستگاه ۲','B')]})]);
  const original=buildWeeklyInjectionSuggestion(context).rows[0];
  const edit={...original,machineCode:'دستگاه ۲',startDate:'1405/09/09',endDate:'1405/09/09',targetCount:2400};
  const [moved]=validateWeeklyInjectionSelection(context,[edit]);
  assert.deepEqual([moved.setupMinutes,moved.estimatedMinutes,moved.materialKg],[30,330,12]);
  assert.throws(()=>validateWeeklyInjectionSelection(context,[{...edit,targetCount:4100}]),/ظرفیت/);
  assert.throws(()=>validateWeeklyInjectionSelection(context,[{...edit,machineCode:'دستگاه نامرتبط'}]),/دستگاه/);
  assert.throws(()=>validateWeeklyInjectionSelection(context,[{...edit,startDate:'1405/09/12',endDate:'1405/09/12'}]),/روز/);
  assert.throws(()=>validateWeeklyInjectionSelection(context,[edit,{...edit,targetCount:1700}]),/ظرفیت/);
});
