import assert from 'node:assert/strict';

// Actual route on the isolated SQLite fixture. This changes only its in-memory
// simulated permissions, restoring them after each check.
export async function assertModuleReportPersonnelPrivacy(f,recordId){
 const original=f.state.user;
 const rest=original.permissions.filter(p=>p.viewId!=='module'&&p.viewId!=='reports');
 const modulePermission={viewId:'module',canView:1,canRecord:0,canEdit:0,canApprove:0};
 const request=async query=>f.apis.module.GET(new Request('http://local.invalid/api/module-records'+query));
 try{
  f.state.user={...original,permissions:[...rest,modulePermission]};
  for(const query of ['','?report=1']){
   const response=await request(query);assert.equal(response.status,200,await response.clone().text());
   const row=(await response.json()).records.find(r=>r.id===recordId);assert.ok(row);
   assert.ok(!('operatorPersonnelNumber' in row));assert.ok(!('operatorPersonnelId' in row));
   assert.ok(row.helpers.every(h=>!('verifiedPersonnelNumber' in h)));
  }
  f.state.user={...original,permissions:[...rest,modulePermission,{viewId:'reports',canView:1,canRecord:0,canEdit:0,canApprove:0}]};
  const response=await request('?report=1');assert.equal(response.status,200,await response.clone().text());
  const row=(await response.json()).records.find(r=>r.id===recordId);assert.equal(row.operatorPersonnelNumber,'LOCAL-STAT-CI');assert.equal(row.operatorPersonnelId,'PERSON-STAT-CI');
  assert.doesNotMatch(JSON.stringify(row),/agreedSalary|agreed_salary|iban|maritalStatus|childrenCount/);
  f.state.user={...original,permissions:[...rest,{viewId:'reports',canView:1}]};
  assert.equal((await request('?report=1')).status,403);
 }finally{f.state.user=original;}
}
