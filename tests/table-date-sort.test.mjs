import test from 'node:test';
import assert from 'node:assert/strict';
import {tableDateKey,defaultTableSort,tableWindow} from '../app/lib/ui-feedback.mjs';
test('date order handles Persian Arabic and Latin digits, unpadded dates and mixed calendars',()=>{
 const values=['۱۴۰۵/۷/۲','1405/07/12','١٤٠٥/٠٦/٣١','2026-10-19','—',''];
 const rows=values.map(text=>({text,cells:[text]})),sort=defaultTableSort(['تاریخ ثبت']);
 assert.deepEqual(tableWindow(rows,'',sort,1).visible.map(r=>r.text),['2026-10-19','1405/07/12','۱۴۰۵/۷/۲','١٤٠٥/٠٦/٣١','—','']);
 assert.deepEqual(tableWindow(rows,'',{...sort,direction:1},1).visible.map(r=>r.text),['١٤٠٥/٠٦/٣١','۱۴۰۵/۷/۲','1405/07/12','2026-10-19','—','']);
 assert.equal(tableDateKey('۱۴۰۵/۷/۲'),'1405/07/02 00:00:00');
 assert.equal(defaultTableSort(['شماره','تاریخچه','عملیات']),null);
});
test('sort is stable, applies before pagination and respects explicit raw sort values',()=>{
 const rows=Array.from({length:60},(_,i)=>({text:'ردیف '+i,cells:['متن تاریخ'],sortCells:[`1405/07/${String(i%27+1).padStart(2,'0')}`]}));
 const result=tableWindow(rows,'',{column:0,direction:-1,type:'date'},1);
 assert.equal(result.matched.length,60);assert.equal(result.visible.length,25);
 assert.equal(result.visible[0].text,'ردیف 26');assert.equal(result.visible[1].text,'ردیف 53');
});
test('ISO instants use Tehran calendar, preserving time and equal-instant offset order',()=>{
 assert.equal(tableDateKey('2026-10-19T21:00:00Z'),'1405/07/28 00:30:00');
 assert.equal(tableDateKey('2026-10-20T00:30:00+03:30'),'1405/07/28 00:30:00');
});
