import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {approvedSlots,identityPin,previewChart,applyChart,readChart,editPublishedSlot,ownPublishedTitles,publishedAccountTitles} from '../app/lib/org-chart-publication.mjs';
import {factoryManagerAccountId,factoryManagerPersonnelId,ownerAccountId} from '../app/lib/factory-hr-approval.mjs';

function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(`CREATE TABLE personnel(id TEXT PRIMARY KEY,full_name TEXT,is_active INTEGER);
 CREATE TABLE factory_users(id TEXT PRIMARY KEY,display_name TEXT,is_active INTEGER);
 CREATE TABLE daily_report_penalty_links(user_id TEXT,personnel_id TEXT);
 CREATE TABLE hr_positions(id TEXT PRIMARY KEY,is_active INTEGER,is_final_approver INTEGER);
 CREATE TABLE hr_position_assignments(position_id TEXT,personnel_id TEXT,ends_at TEXT);
 CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT);`);
 db.exec(readFileSync(new URL('../drizzle/0153_org_chart_publications.sql',import.meta.url),'utf8'));
 db.prepare('INSERT INTO factory_users VALUES(?,?,1)').run(ownerAccountId,'حساب نمونه');
 db.exec("INSERT INTO hr_positions VALUES('POS-FACTORY-MANAGER',1,1)");
 db.prepare("INSERT INTO hr_position_assignments VALUES('POS-FACTORY-MANAGER',?,'')").run(factoryManagerPersonnelId);
 const pins={};
 for(const ref of [21,44,67,98,108,128,138,189,287,296,317,380]){
   const id=ref===21?factoryManagerPersonnelId:'p'+ref,name='شخص '+ref;
   db.prepare('INSERT INTO personnel VALUES(?,?,1)').run(id,name);pins[ref]=identityPin(id,name);
 }
 const adapter={prepare(sql){let args=[];const s=db.prepare(sql);return {bind(...a){args=a;return this;},first(){return s.get(...args);},all(){return {results:s.all(...args)};},run(){return {meta:{changes:s.run(...args).changes}};}};},
 batch(stmts){db.exec('BEGIN');try{const res=stmts.map(s=>s.run());db.exec('COMMIT');return res;}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,adapter,pins,actor:{id:ownerAccountId,displayName:'مالک'}};
}
test('approved Visio preview preserves all 24 slots, exclusive planning and shared purchase/HR holder, account-only owner and exact source edges',async t=>{
 const {adapter,pins,db}=fixture(t);const view=await previewChart(adapter,pins);
 assert.equal(approvedSlots.length,24);assert.equal(view.positions.length,24);
 assert.equal(view.positions.filter(p=>p.holders.length).length,14);
 assert.equal(view.positions.filter(p=>p.vacancy==='explicit').length,2);
 assert.equal(view.positions.filter(p=>p.vacancy==='unassigned').length,8);
 const pos=id=>view.positions.find(p=>p.id===id);
 assert.deepEqual(pos(108).holders,['شخص 108']);
 assert.deepEqual(pos(98).holders,['شخص 98']);
 assert.deepEqual(pos(164).holders,pos(98).holders);
 assert.deepEqual(pos(11).holders,['حساب نمونه']);assert.equal(pos(138).parentId,21);assert.equal(pos(392).parentId,138);
 assert.equal(await readChart(adapter),null);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM personnel').get().n,12);
});
test('reviewed signature applies once, audit atomically preserves operational HR and hides holder IDs from reader',async t=>{
 const {adapter,pins,db,actor}=fixture(t);const preview=await previewChart(adapter,pins);
 await assert.rejects(()=>applyChart(adapter,actor,'stale',pins),/پیش‌نمایش/);
 await applyChart(adapter,actor,preview.revision,pins);await applyChart(adapter,actor,preview.revision,pins);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM audit_events').get().n,1);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM org_chart_publications').get().n,1);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hr_position_assignments').get().n,1);
 const result=await readChart(adapter);assert.deepEqual(result.positions,preview.positions);
 assert.ok(!JSON.stringify(result).includes(factoryManagerPersonnelId));
});
test('two reviewers confirming the same preview concurrently share one publication and audit',async t=>{
 const {adapter,pins,db,actor}=fixture(t);const {revision}=await previewChart(adapter,pins);
 const [left,right]=await Promise.all([applyChart(adapter,actor,revision,pins),applyChart(adapter,actor,revision,pins)]);
 assert.deepEqual(left,right);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM audit_events').get().n,1);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM org_chart_publications').get().n,1);
});

test('editor revises one published position from the original snapshot and self titles follow explicit identities',async t=>{
 const {db,adapter,pins,actor}=fixture(t);
 db.exec("INSERT INTO daily_report_penalty_links VALUES('purchase-account','p98'),('planner-account','p108')");
 const preview=await previewChart(adapter,pins);
 await applyChart(adapter,actor,preview.revision,pins);
 assert.deepEqual(await ownPublishedTitles(adapter,actor.id),['معاونت تولید']);
 assert.deepEqual(await ownPublishedTitles(adapter,'purchase-account'),['مسئول خرید','مسئول اداری و منابع انسانی']);
 assert.deepEqual(await ownPublishedTitles(adapter,'planner-account'),['مسئول برنامه‌ریزی']);
 assert.deepEqual(await ownPublishedTitles(adapter,'other'),[]);
 db.prepare('INSERT INTO factory_users VALUES(?,?,1)').run(factoryManagerAccountId,'حساب مدیر');
 assert.deepEqual(await ownPublishedTitles(adapter,factoryManagerAccountId),['مدیر کارخانه']);
 db.prepare('INSERT INTO daily_report_penalty_links VALUES(?,?)').run('conflict',factoryManagerPersonnelId);
 assert.deepEqual(await ownPublishedTitles(adapter,factoryManagerAccountId),[]);
 const editView=await readChart(adapter,true);
 assert.deepEqual(editView.positions.find(row=>row.id===108).holderKeys,['person:p108']);
 const payload={slotId:108,title:'برنامه‌ریزی تولید',parentId:98,holderKeys:['person:p98'],expectedRevision:preview.revision};
 const edit=await editPublishedSlot(adapter,actor,payload);
 assert.notEqual(edit.revision,preview.revision);
 const saved=await readChart(adapter);
 assert.deepEqual(saved.positions.filter(row=>row.id!==108),preview.positions.filter(row=>row.id!==108));
 assert.deepEqual(saved.positions.find(row=>row.id===108),{id:108,parentId:98,title:payload.title,holders:['شخص 98'],vacancy:null});
 assert.deepEqual(await ownPublishedTitles(adapter,'purchase-account'),['مسئول خرید',payload.title,'مسئول اداری و منابع انسانی']);
 assert.deepEqual(await ownPublishedTitles(adapter,'planner-account'),[]);
 await assert.rejects(()=>editPublishedSlot(adapter,actor,payload),/تغییر/);
 await assert.rejects(()=>editPublishedSlot(adapter,actor,{...payload,expectedRevision:edit.revision,slotId:98,parentId:108}),/چرخه/);
 await assert.rejects(()=>editPublishedSlot(adapter,actor,{...payload,expectedRevision:edit.revision,holderKeys:['person:unknown']}),/فعال/);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM hr_position_assignments').get().n,1);
 const audit=db.prepare("SELECT * FROM audit_events WHERE action='edit_chart_slot'").all();
 assert.equal(audit.length,1);assert.equal(audit[0].created_by_user_id,actor.id);
 assert.equal(JSON.parse(audit[0].before_data).title,'مسئول برنامه‌ریزی');assert.equal(JSON.parse(audit[0].after_data).title,payload.title);
 db.exec("INSERT INTO daily_report_penalty_links VALUES('duplicate-login','p98')");
 assert.deepEqual(await ownPublishedTitles(adapter,'purchase-account'),[]);
});

test('inactive, ambiguous, renamed or reassigned identities and manager mismatch fail closed',async t=>{
 const {adapter,pins,db}=fixture(t);
 for(const change of ["UPDATE personnel SET is_active=0 WHERE id='p44'","INSERT INTO personnel VALUES('other','شخص 44',1)","UPDATE personnel SET full_name='شخص نو' WHERE id='p44'","UPDATE hr_positions SET is_final_approver=0","UPDATE factory_users SET is_active=0"]){
  db.exec('SAVEPOINT checkcase');db.exec(change);await assert.rejects(()=>previewChart(adapter,pins));db.exec('ROLLBACK TO checkcase; RELEASE checkcase');
 }
});

test('concurrent edits and a newly inactive assignee cannot overwrite a newer chart or add an audit',async t=>{
 const {db,adapter,pins,actor}=fixture(t);
 const preview=await previewChart(adapter,pins);await applyChart(adapter,actor,preview.revision,pins);
 const payload={slotId:118,parentId:21,title:'کیفیت',holderKeys:['person:p108'],expectedRevision:preview.revision};
 const write=adapter.batch;
 adapter.batch=statements=>{db.exec("UPDATE personnel SET is_active=0 WHERE id='p108'");return write(statements);};
 await assert.rejects(()=>editPublishedSlot(adapter,actor,payload),/تغییر/);
 assert.deepEqual(await readChart(adapter),preview);
 adapter.batch=write;db.exec("UPDATE personnel SET is_active=1 WHERE id='p108'");
 const replies=await Promise.allSettled([editPublishedSlot(adapter,actor,payload),editPublishedSlot(adapter,actor,{...payload,title:'کنترل'})]);
 assert.equal(replies.filter(reply=>reply.status==='fulfilled').length,1);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='edit_chart_slot'").get().n,1);
});
test('directory drift after preview and an audit failure roll back without changing HR or storing chart',async t=>{
 const {adapter,pins,db,actor}=fixture(t);const {revision}=await previewChart(adapter,pins);
 const batch=adapter.batch;adapter.batch=stmts=>{db.exec("UPDATE personnel SET is_active=0 WHERE id='p44'");return batch(stmts);};
 await assert.rejects(()=>applyChart(adapter,actor,revision,pins));assert.equal(await readChart(adapter),null);
 db.exec("UPDATE personnel SET is_active=1 WHERE id='p44'");adapter.batch=batch;
 db.exec("CREATE TRIGGER refuse_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'audit'); END");
 await assert.rejects(()=>applyChart(adapter,actor,revision,pins));assert.equal(await readChart(adapter),null);
});

test('the roles directory projects every account using the same published titles as the header',async t=>{
 const {adapter,pins,actor,db}=fixture(t);
 const addAccount=db.prepare('INSERT INTO factory_users VALUES(?,?,?)');
 for(const id of [factoryManagerAccountId,'purchase-account','planner-account','unassigned-account','inactive-account']) {
   addAccount.run(id,'حساب نمونه',Number(id!=='inactive-account'));
 }
 db.exec("INSERT INTO daily_report_penalty_links VALUES ('purchase-account','p98'),('planner-account','p108')");
 const preview=await previewChart(adapter,pins);
 await applyChart(adapter,actor,preview.revision,pins);
 const before=db.prepare('SELECT total_changes() n').get().n;
 const rolesDirectory=await publishedAccountTitles(adapter);
 assert.equal(Object.keys(rolesDirectory).length,6);
 assert.deepEqual(rolesDirectory[actor.id],['معاونت تولید']);
 assert.deepEqual(rolesDirectory[factoryManagerAccountId],['مدیر کارخانه']);
 assert.deepEqual(rolesDirectory['purchase-account'],['مسئول خرید','مسئول اداری و منابع انسانی']);
 assert.deepEqual(rolesDirectory['unassigned-account'],[]);
 assert.deepEqual(rolesDirectory['inactive-account'],[]);
 for(const [account,titles] of Object.entries(rolesDirectory)) assert.deepEqual(titles,await ownPublishedTitles(adapter,account));
 assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
 db.exec("INSERT INTO daily_report_penalty_links VALUES ('unassigned-account','p98')");
 assert.deepEqual((await publishedAccountTitles(adapter))['purchase-account'],[]);
 assert.deepEqual((await publishedAccountTitles(adapter))['unassigned-account'],[]);
});
