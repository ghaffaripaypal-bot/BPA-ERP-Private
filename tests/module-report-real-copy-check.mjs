// Read-only local verification against an already-restored SQLite copy.
// Pass the copy path explicitly. No row contents are printed or written.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {laborProductMatches,laborSummary,performanceParticipants} from '../app/lib/module-labor.mjs';

const path=process.argv[2];
if(!path) throw Error('A local, restored database copy is required');
const hash=()=>createHash('sha256').update(readFileSync(path)).digest('hex');
const before=hash(),db=new DatabaseSync(path,{readOnly:true});
const rows=db.prepare(`SELECT id, work_date AS workDate, operator_user_id AS operatorUserId,(SELECT id FROM personnel WHERE id=module_records.operator_user_id) AS operatorPersonnelId,(SELECT personnel_no FROM personnel WHERE id=module_records.operator_user_id) AS operatorPersonnelNumber,operator_name AS operatorName,
 product_name AS productName,module_name AS moduleName,activity_type AS activityType,activity_name AS activityName,
 actual_minutes AS actualMinutes,healthy_count AS healthyCount,performance_min_per_hour AS performanceMinPerHour,
 performance_max_per_hour AS performanceMaxPerHour,
 (SELECT details_json FROM record_operation_details WHERE record_id=module_records.id) AS operationDetails
 FROM module_records`).all();
const helpers=db.prepare('SELECT module_record_id AS recordId,personnel_id AS personnelId,(SELECT id FROM personnel WHERE id=module_record_helpers.personnel_id) AS verifiedPersonnelId,(SELECT personnel_no FROM personnel WHERE id=module_record_helpers.personnel_id) AS verifiedPersonnelNumber,name_snapshot AS name,actual_minutes AS actualMinutes FROM module_record_helpers').all();
for(const row of rows)row.helpers=helpers.filter(h=>h.recordId===row.id);
const team=rows.find(r=>r.helpers.length&&r.healthyCount>0);assert.ok(team,'copy must contain a team record');
const teamRows=performanceParticipants([team]);
assert.equal(teamRows.length,team.helpers.length+1);
assert.equal(teamRows[0].output,team.healthyCount);
assert.ok(teamRows.slice(1).every(r=>r.output===null&&r.result==='گروهی؛ بدون ارزیابی فردی'));
for(const helper of team.helpers)assert.equal(teamRows.find(r=>r.name.startsWith(helper.name+' · ')&&r.role==='کمکی').hours,helper.actualMinutes/60);
for(const helper of team.helpers)if(helper.verifiedPersonnelId)assert.ok(performanceParticipants([team],{person:`id:${helper.verifiedPersonnelId}`}).some(r=>r.role==='کمکی'&&r.hours===helper.actualMinutes/60));
const product=team.productName;const productRows=rows.filter(row=>laborProductMatches(row,product));
assert.ok(productRows.includes(team));assert.ok(productRows.every(row=>laborProductMatches(row,product)));
const groups=laborSummary(rows),mins=groups.reduce((sum,g)=>sum+(g.minutes??0),0);
assert.ok(Math.abs(groups.reduce((sum,g)=>sum+(g.hours??0),0)-mins/60)<1e-8);
db.close();assert.equal(hash(),before,'source copy must stay unchanged');
console.log(JSON.stringify({records:rows.length,helperRows:helpers.length,productFilteredRecords:productRows.length,teamPeople:teamRows.length,totalRecordedMinutes:mins,sourceCopyUnchanged:true}));
