import test from 'node:test';import assert from 'node:assert/strict';import {performanceFixture} from './fixtures/report-performance-api.mjs';
test('real performance GET uses existing scoped indexes in isolated SQLite',async()=>{
 const fixture=await performanceFixture(),queries=[],prepare=fixture.db.prepare.bind(fixture.db);
 fixture.db.prepare=sql=>{if(/^SELECT user_id AS userId,author_name AS authorName,report_date AS reportDate/.test(sql))queries.push(sql);return prepare(sql);};
 try{for(const [user,mode] of [[{id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر'},'inbox'],[{id:'a',displayName:'الف',roleTitle:'کاربر'},'mine']]){
  fixture.setUser(user);const response=await fixture.api.GET(new Request(`http://localhost/api/daily-reports?date=2026-10-29&performance=1&period=this_month&mode=${mode}`));assert.equal(response.status,200);
  const sql=queries.at(-1);assert.ok(sql);const plan=prepare('EXPLAIN QUERY PLAN '+sql).all(...Array((sql.match(/\?/g)||[]).length).fill(user.id)).map(row=>row.detail);
  assert.ok(plan.some(line=>/SEARCH daily_work_reports USING INDEX/.test(line)),plan.join('\n'));
  assert.ok(plan.some(line=>/SEARCH daily_report_reviews USING INDEX/.test(line)),plan.join('\n'));
  console.log(JSON.stringify({mode,plan}));
 }}finally{fixture.db.close();}
});
