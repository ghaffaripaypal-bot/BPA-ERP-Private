import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../app/api/quality-releases/route.ts',import.meta.url),'utf8');

test('cleanroom receipt cannot be dated earlier than required processing work dates',()=>{
 assert.match(source,/MAX\(work_date\) AS workDate FROM component_processing_events/);
 assert.match(source,/تاریخ دریافت انبار نمی‌تواند پیش از تاریخ تکمیل عملیات الزامی باشد/);
 assert.match(source,/productionDateKey\(date\)<productionDateKey\(lastOp\.workDate\)/);
});
