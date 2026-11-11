import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareInjectionOutputBackup,injectionOutputRestoreKeys} from '../app/lib/injection-output-backup.mjs';

const link={old_program_id:'old',new_program_id:'next',created_by_user_id:'u',created_by_name:'actor',created_at:'2026-11-11 00:00:00'};
const old={id:'old',status:'superseded',target_count:80},next={id:'next',status:'in_progress',target_count:50};
const current={data:{injection_plan_successions:[link],injection_weekly_plans:[old,next]}};
const db={prepare(query){return {async first(){return query.includes('injection_plan_successions')?{name:'injection_plan_successions'}:null;},async all(){return {results:query.includes('SELECT * FROM injection_plan_successions')?[link]:[]};}};}};
const invalid=message=>{throw Error(message);};

test('JSON restore cannot erase immutable succession or rewind either linked plan',async()=>{
 assert.equal(injectionOutputRestoreKeys.injection_plan_successions,'old_program_id');
 await assert.rejects(()=>prepareInjectionOutputBackup(db,{data:{injection_plan_successions:[]}},current,['injection_plan_successions'],invalid),/سابقهٔ نسخه/);
 await assert.rejects(()=>prepareInjectionOutputBackup(db,{data:{injection_plan_successions:[{...link,new_program_id:'other'}]}},current,['injection_plan_successions'],invalid),/سابقهٔ نسخه/);
 await assert.rejects(()=>prepareInjectionOutputBackup(db,{data:{injection_weekly_plans:[{...old,status:'in_progress'},next]}},current,['injection_weekly_plans'],invalid),/برنامه‌های دارای سابقه/);
 await assert.doesNotReject(()=>prepareInjectionOutputBackup(db,{data:{injection_plan_successions:[link],injection_weekly_plans:[old,next]}},current,['injection_plan_successions','injection_weekly_plans'],invalid));
});

test('JSON restore cannot erase explicit workflow attribution or rewind its parents',async()=>{
 const row={workflow_record_id:'w',program_row_id:'p',created_by_user_id:'u',created_by_name:'actor',created_at:'now'},wf={id:'w',accepted_count:3},plan={id:'p',status:'in_progress'};
 const db2={prepare(query){return {async first(){return query.includes('injection_workflow_program_links')?{name:'injection_workflow_program_links'}:null;},async all(){return {results:query.includes('SELECT * FROM injection_workflow_program_links')?[row]:[]};}};}};
 const current2={data:{injection_workflow_program_links:[row],workflow_records:[wf],injection_weekly_plans:[plan]}};
 assert.equal(injectionOutputRestoreKeys.injection_workflow_program_links,'workflow_record_id');
 await assert.rejects(()=>prepareInjectionOutputBackup(db2,{data:{injection_workflow_program_links:[]}},current2,['injection_workflow_program_links'],invalid));
 await assert.rejects(()=>prepareInjectionOutputBackup(db2,{data:{workflow_records:[{...wf,accepted_count:0}]}},current2,['workflow_records'],invalid));
 await assert.rejects(()=>prepareInjectionOutputBackup(db2,{data:{injection_weekly_plans:[{...plan,status:'superseded'}]}},current2,['injection_weekly_plans'],invalid));
});
