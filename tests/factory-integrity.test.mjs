import test from 'node:test';
import assert from 'node:assert/strict';
import {actualDateError,productionDateKey,planCalendarIssue,backupHealth,traceableLot} from '../app/lib/factory-integrity.mjs';
import {tableWindow,traceText,statusText} from '../app/lib/ui-feedback.mjs';

test('actual dates use Tehran midnight and distinguish scheduled future dates from completed work',()=>{
 const now=new Date('2026-10-12T21:15:00Z');
 assert.equal(actualDateError('۱۴۰۵/۰۷/۲۱','1405/07/20',now),'');
 assert.match(actualDateError('1405/07/22','',now),/آینده/);
 assert.match(actualDateError('1405/07/19','1405/07/20',now),/پیش از/);
 assert.equal(productionDateKey('2026-10-13'),'1405/07/21');
 assert.equal(productionDateKey('bad-date'),'');
});
test('month mismatches are detected without rewriting legacy identifiers or assigning targets to another month',()=>{
 const p={planCode:'AP0506-3',planMonth:'شهریور ۱۴۰۵',startDate:'1405/07/01',dueDate:'1405/07/25'};
 assert.match(planCalendarIssue(p),/ماه برنامه/);
 assert.equal(planCalendarIssue({...p,planMonth:'مهر ۱۴۰۵'}),'');
 assert.equal(p.planCode,'AP0506-3');assert.equal(p.planMonth,'شهریور ۱۴۰۵');
 assert.equal(planCalendarIssue({planMonth:'شهریور ۱۴۰۵',startDate:'1405/06/01',dueDate:'1405/06/25'}),'');
});
test('daily backup health recognises yesterday UTC as today Tehran and reports failure, delay and recovery',()=>{
 const now=new Date('2026-10-13T03:00:00Z');
 const ok={action:'auto_export',createdAt:'2026-10-12 21:00:41'};
 assert.equal(backupHealth([ok],now).status,'healthy');
 assert.equal(backupHealth([],now).status,'overdue');
 assert.equal(backupHealth([],new Date('2026-10-12T21:10:00Z')).status,'pending');
 const fail={action:'auto_export_failed',createdAt:'2026-10-12 21:01:00'};
 assert.equal(backupHealth([ok,fail],now).status,'failed');
 assert.equal(backupHealth([fail,{...ok,createdAt:'2026-10-12T21:05:00Z'}],now).status,'healthy');
});
test('sorting uses actual person values and preserves complete searching through secondary descriptions',()=>{
 const rows=[{text:'۲ - زهرا همکار',cells:['گزارش ۲ زهرا'],sortCells:['زهرا']},{text:'۱ - آیدا همکار',cells:['گزارش ۱ آیدا'],sortCells:['آیدا']}];
 assert.equal(tableWindow(rows,'',{column:0,direction:1},1).visible[0].sortCells[0],'آیدا');
 assert.equal(tableWindow(rows,'همکار زهرا',null,1).matched.length,1);
 assert.equal(tableWindow(rows,'',{column:0,direction:-1},1).visible[0].sortCells[0],'زهرا');
});
test('trace counts and types are localised while technical identities and multi-day Lot strings remain intact',()=>{
 assert.equal(traceText('سالم 380 · تعمیری 2 · ضایعات 0 · TD050507001'),'سالم ۳۸۰ · تعمیری ۲ · ضایعات ۰ · TD050507001');
 for(const type of ['label','consumable','assembly'])assert.notEqual(statusText(type),type);
 assert.equal(traceableLot('TD050507001'),true);assert.equal(traceableLot('—'),false);
});
