import test from 'node:test';import assert from 'node:assert/strict';
import {reportRangeError,reportDate,inReportRange,auditInstantSql,auditPageQuery,reportPageCursor} from '../app/lib/management-report-filters.mjs';
test('reversed or impossible Jalali dates are errors, not an empty report',()=>{
 assert.match(reportRangeError('۱۴۰۵/۰۷/۲۷','1405/07/01'),/پایان/);
 assert.match(reportRangeError('1405/07/31',''),/معتبر/);
 assert.equal(reportRangeError('1405/07/01','1405/07/30'),'');
 assert.equal(inReportRange('2026-10-19 21:00:00','1405/07/28','1405/07/28'),true,'UTC timestamp belongs to next Tehran day');
 assert.equal(reportDate('۱۴۰۵/۰۷/۲۱'),'1405/07/21');
});
test('audit filters run before the row limit with Tehran midnight UTC boundaries',()=>{
 const q=auditPageQuery(new URLSearchParams({from:'1405/07/27',to:'1405/07/27',pageSize:'25',cursor:JSON.stringify(['2026-10-19 09:00:00','A2'])}));
 assert.ok(q.where.includes(`${auditInstantSql()} >= datetime(?)`));assert.ok(q.where.includes('id < ?'));
 assert.deepEqual(q.args,['2026-10-18 20:30:00','2026-10-19 20:30:00','2026-10-19 09:00:00','2026-10-19 09:00:00','A2']);assert.equal(q.size,25);
 assert.throws(()=>reportPageCursor('["x"]'),/معتبر/);
 assert.throws(()=>auditPageQuery(new URLSearchParams({from:'1405/07/30',to:'1405/07/01'})),/پایان/);
});

test('Gregorian URL dates cannot silently filter Jalali rows to zero',()=>{assert.match(reportRangeError('2026-10-19',''),/شمسی/);assert.match(reportRangeError('1405-07-27',''),/شمسی/);});

test('report keys normalize historical digit widths and reject malformed dates without rolling days forward',()=>{
 for(const value of ['۱۴۰۵/۹/۳','1405/9/03','١٤٠٥-٠٩-٣','1405/09/03'])assert.equal(reportDate(value),'1405/09/03',value);
 for(const value of ['1405/00/10','1405/07/31','1404/12/30','1405/9/30foo','2026-02-30','tomorrow','0'])assert.equal(reportDate(value),'',value);
 assert.equal(reportDate('۱۴۰۳/۱۲/۳۰'),'1403/12/30');
 assert.equal(reportRangeError('۱۴۰۵/۹/۳','1405/9/10'),'');
 assert.equal(inReportRange('۱۴۰۵/۹/۳','1405/9/3','۱۴۰۵/۹/۱۰'),true);
 assert.equal(inReportRange('1405/9/3','1405/9/10',''),false);
 assert.equal(inReportRange('1405/09/03','','bad'),false);
 assert.equal(reportDate('2026-10-19T23:59:59+03:30'),'1405/07/27');
 assert.equal(reportDate('2026-10-19 20:30:00.100'),'1405/07/28');
});
