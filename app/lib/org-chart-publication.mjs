import {createHash,randomUUID} from 'node:crypto';
import {factoryManagerPersonnelId,factoryManagerAccountId,ownerAccountId} from './factory-hr-approval.mjs';

export const chartSource='ea8f53dda6fbc263db3a6ec8dbaa41a64c72b0dd2d569e65dd8fd969670b0693';
// Reviewed Visio shape IDs, reporting edges and occupant references. Slots 88 and 118 were explicitly vacant.
export const approvedSlots=[
  [11,0,'معاونت تولید',['owner']], [21,11,'مدیر کارخانه',[21]],
  [44,21,'مسئول انبار',[44]], [67,21,'سرپرست نت',[67]],
  [88,21,'مسئول فنی و تضمین کیفیت',[]], [98,21,'مسئول خرید',[98]],
  [108,21,'مسئول برنامه‌ریزی',[108]], [118,21,'سرپرست کنترل کیفیت',[]],
  [128,21,'سرپرست تزریق',[128]], [138,21,'سرپرست مونتاژ',[138]],
  [164,21,'مسئول اداری و منابع انسانی',[98]], [189,21,'مسئول بازرگانی',[189]],
  [215,128,'اپراتور تزریق',[]], [258,67,'تأسیسات و زیرساخت',[]], [267,67,'مکانیک و برق',[]],
  [278,138,'اپراتور مونتاژ',[]], [287,138,'مسئول بسته‌بندی',[287]], [296,138,'مسئول انبار CR',[296]],
  [308,164,'مسئول خدمات',[]], [317,118,'بازرس حین تولید و نهایی',[317]],
  [326,118,'بازرس کنترل اقلام ورودی',[]], [369,44,'کمک انباردار',[]],
  [380,88,'کارشناس روش‌ها',[380]], [392,138,'خدمات شستشو',[]],
];
const approvedPins={
  "21": "5629e774e6444a06e70b8b400221781855d979fcb51605586afb383daaea7185",
  "44": "e6670be147f0e40ac7896c2c0c45b5358514bc4d1157fbd1362038b977ea2533",
  "67": "abd08a2d2d41d04c881f84f935c4cb2732b396968b05ed6f0a69fb0e3f32f64e",
  "98": "771c3702e1acf704aa11de0206edd9cbcf5fe9206ec1a6e4b098df183411bcc7",
  "108": "8f69b9731d54ce9287c6f946678fe8edc32c0ba150b6bb37a428432c35b99339",
  "128": "ce3406181a24abbd56ed9ee50f2071b3a93510499104ef998fc68f33d6540e6a",
  "138": "7865c2aebc15f776c0cc2939aa3e358f8c8481113a960d09ce90176a0d243079",
  "189": "f199ee77031fb86392ee2a7530d81bf93791811e5ba3887aa73c9b6e6caa5912",
  "287": "4c10e615e2aa3bec6bd2198d658bee0d02e660c156c7568effedab3fe7a56233",
  "296": "ac4c92fd7c1c9ed883a7c65756f2c967e074bd4fc925b16933ae8799c595b967",
  "317": "c795e58138d039710e5d5cba6e0a4976449408e755f308ed9bbe0404851ce0ca",
  "380": "6cd8e8e326da8ef2c3694aef37481c918b5a446b6b331d3ae18c0d0e12feb1a1"
};
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const key=name=>name.replaceAll('ي','ی').replaceAll('ك','ک').replace(/[\s\u200c]+/gu,'');
export const identityPin=(id,name)=>digest([chartSource,id,key(name)]);

function conflict(message){throw Object.assign(new Error(message),{status:409});}
const directorySql=`SELECT json_group_array(json_array(id,full_name)) AS state FROM
 (SELECT id,full_name FROM personnel WHERE is_active=1 ORDER BY id)`;
const managerSql=`SELECT COUNT(*)=1 AND MIN(a.personnel_id)=? AS ok FROM hr_position_assignments a
 JOIN hr_positions p ON p.id=a.position_id AND p.is_active=1 AND p.is_final_approver=1
 WHERE a.position_id='POS-FACTORY-MANAGER' AND a.ends_at=''`;

function visible(holders,revision){
 return {sourceHash:chartSource,revision,positions:approvedSlots.map(([id,parentId,title,refs])=>({
   id,parentId,title,holders:refs.map(ref=>holders[ref].name),
   vacancy:refs.length?null:([88,118].includes(id)?'explicit':'unassigned'),
 }))};
}

async function resolveRoster(db,pins){
 const {state}=await db.prepare(directorySql).first();
 const directory=JSON.parse(state);
 const people=new Map(directory.map(([id,name])=>[identityPin(id,name),{id,name}]));
 const holders={};
 for(const [ref,pin] of Object.entries(pins)){
   const person=people.get(pin);
   if(!person||directory.filter(([,name])=>key(name)===key(person.name)).length!==1){
     conflict('هویت فعال و یکتای متصدی جایگاه '+ref+' با چارت مصوب تطبیق ندارد.');
   }
   holders[ref]=person;
 }
 const owner=await db.prepare('SELECT id,display_name AS name FROM factory_users WHERE id=? AND is_active=1').bind(ownerAccountId).first();
 const manager=await db.prepare(managerSql).bind(factoryManagerPersonnelId).first();
 if(!owner||!manager?.ok||holders[21]?.id!==factoryManagerPersonnelId)conflict('حساب مالک یا متصدی فعلی سمت مدیر کارخانه با چارت تطبیق ندارد.');
 holders.owner={id:owner.id,name:owner.name};
 return {holders,state,revision:digest([chartSource,approvedSlots,holders])};
}

export async function previewChart(db,pins=approvedPins){
 const {holders,revision}=await resolveRoster(db,pins);
 return visible(holders,revision);
}
async function storedChart(db){
 const row=await db.prepare('SELECT revision,holders_json FROM org_chart_publications WHERE source_hash=?').bind(chartSource).first();
 if(!row)return null;
 const stored=JSON.parse(row.holders_json);
 const positions=stored.positions??approvedSlots.map(([id,parentId,title,refs])=>({
   id,parentId,title,holders:refs.map(ref=>({...stored[ref],type:ref==='owner'?'account':'person'})),
   vacancy:refs.length?null:([88,118].includes(id)?'explicit':'unassigned')
 }));
 return {revision:row.revision,positions};
}
const holderKey=holder=>holder.type+':'+holder.id;
function publishedView(chart,editing){
 return {sourceHash:chartSource,revision:chart.revision,positions:chart.positions.map(slot=>({
   ...slot,holders:slot.holders.map(holder=>holder.name),
   ...(editing?{holderKeys:slot.holders.map(holderKey)}:{})
 }))};
}
export async function readChart(db,editing=false){
 const chart=await storedChart(db);
 return chart?publishedView(chart,editing):null;
}
const uniquePersonnelAccountLinks = `SELECT candidate.user_id AS accountId,candidate.personnel_id AS id FROM
 (SELECT user_id,MIN(personnel_id) AS personnel_id FROM daily_report_penalty_links GROUP BY user_id HAVING COUNT(*)=1) candidate
 WHERE NOT EXISTS(SELECT 1 FROM daily_report_penalty_links other
   WHERE other.personnel_id=candidate.personnel_id AND other.user_id<>candidate.user_id)`;

async function independentManagerPersonnel(db){
 const manager=await db.prepare(`SELECT p.id FROM personnel p JOIN factory_users u ON u.id=? AND u.is_active=1
   WHERE p.id=? AND p.is_active=1 AND (SELECT ok FROM (${managerSql}))
   AND NOT EXISTS(SELECT 1 FROM daily_report_penalty_links WHERE user_id=u.id OR personnel_id=p.id)`)
   .bind(factoryManagerAccountId,factoryManagerPersonnelId,factoryManagerPersonnelId).first();
 return manager?.id;
}

function titlesForHolder(chart,userId,personnelId){
 return chart.positions.filter(slot=>slot.holders.some(holder=>holder.type==='account'?holder.id===userId:holder.id===personnelId)).map(slot=>slot.title);
}

export async function ownPublishedTitles(db,userId){
 const chart=await storedChart(db);
 if(!chart)return [];
 const linked=await db.prepare(uniquePersonnelAccountLinks+' AND candidate.user_id=?').bind(userId).first();
 const personnelId=linked?.id??(userId===factoryManagerAccountId?await independentManagerPersonnel(db):undefined);
 return titlesForHolder(chart,userId,personnelId);
}

export async function publishedAccountTitles(db){
 const {results:accounts}=await db.prepare('SELECT id FROM factory_users ORDER BY rowid').all();
 const chart=await storedChart(db);
 if(!chart)return Object.fromEntries(accounts.map(({id})=>[id,[]]));
 const {results:links}=await db.prepare(uniquePersonnelAccountLinks).all();
 const personnelByAccount=new Map(links.map(link=>[link.accountId,link.id]));
 if(!personnelByAccount.has(factoryManagerAccountId)){
  personnelByAccount.set(factoryManagerAccountId,await independentManagerPersonnel(db));
 }
 return Object.fromEntries(accounts.map(({id})=>[id,titlesForHolder(chart,id,personnelByAccount.get(id))]));
}
export async function editPublishedSlot(db,actor,payload){
 const chart=await storedChart(db);
 if(!chart||chart.revision!==payload.expectedRevision)conflict('چارت تغییر کرده است. آخرین نسخه را دریافت کنید.');
 const slot=chart.positions.find(row=>row.id===payload.slotId);
 const title=typeof payload.title==='string'?payload.title.trim():'';
 const keys=payload.holderKeys;
 if(!slot||!title||title.length>120||!Array.isArray(keys)||keys.length>50||new Set(keys).size!==keys.length)conflict('سمت یا فهرست متصدیان معتبر نیست.');
 const parentId=payload.parentId;
 if(slot.parentId===0?parentId!==0:!chart.positions.some(row=>row.id===parentId))conflict('سمت بالادست معتبر نیست.');
 for(let ancestor=parentId;ancestor;ancestor=chart.positions.find(row=>row.id===ancestor).parentId){
   if(ancestor===slot.id)conflict('سمت بالادست باعث ایجاد چرخه در چارت می‌شود.');
 }
 const holders=[];
 const newAssignments=[];
 for(const key of keys){
   if(typeof key!=='string'||!key.includes(':'))conflict('متصدی معتبر نیست.');
   const index=key.indexOf(':'),type=key.slice(0,index),id=key.slice(index+1);
   if(!['person','account'].includes(type))conflict('نوع متصدی معتبر نیست.');
   const source=type==='account'?'SELECT display_name AS name FROM factory_users':'SELECT full_name AS name FROM personnel';
   const active=await db.prepare(source+' WHERE id=? AND is_active=1').bind(id).first();
   const prior=slot.holders.find(holder=>holderKey(holder)===key);
   if(!active&&!prior)conflict('متصدی انتخاب‌شده فعال نیست.');
   holders.push({id,name:active?.name??prior.name,type});
   if(!prior)newAssignments.push({id,type,name:active.name});
 }
 const next={...slot,parentId,title,holders,vacancy:holders.length?null:(slot.vacancy??'unassigned')};
 const positions=chart.positions.map(row=>row.id===slot.id?next:row);
 if(digest([slot.title,slot.parentId,slot.holders.map(holderKey)])===digest([title,parentId,keys]))return publishedView(chart,true);
 const revision=digest([chart.revision,positions]);
 const result=await db.batch([
   db.prepare(`UPDATE org_chart_publications SET revision=?,holders_json=? WHERE source_hash=? AND revision=?
     AND NOT EXISTS(SELECT 1 FROM json_each(?) h WHERE
       CASE json_extract(h.value,'$.type') WHEN 'account' THEN NOT EXISTS(
         SELECT 1 FROM factory_users WHERE id=json_extract(h.value,'$.id') AND display_name=json_extract(h.value,'$.name') AND is_active=1)
       ELSE NOT EXISTS(SELECT 1 FROM personnel WHERE id=json_extract(h.value,'$.id') AND full_name=json_extract(h.value,'$.name') AND is_active=1) END)`)
     .bind(revision,JSON.stringify({positions}),chartSource,chart.revision,JSON.stringify(newAssignments)),
   db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
     SELECT ?,'org-chart','edit_chart_slot','org_chart_publication',?,'ویرایش جایگاه چارت سازمانی',?,?,?,? WHERE changes()=1`)
     .bind(randomUUID(),String(slot.id),JSON.stringify(slot),JSON.stringify(next),actor.id,actor.displayName)
 ]);
 if(result[0].meta.changes!==1)conflict('چارت یا اطلاعات متصدی هم‌زمان تغییر کرد. صفحه را تازه کنید.');
 return publishedView({positions,revision},true);
}

export async function applyChart(db,actor,expected,pins=approvedPins){
 const existing=await readChart(db);
 if(existing){
   if(expected===existing.revision)return existing;
   conflict('این نسخه از چارت قبلاً با پیش‌نمایش دیگری ثبت شده است.');
 }
 const {holders,state,revision}=await resolveRoster(db,pins);
 if(expected!==revision)conflict('پیش‌نمایش به‌روز چارت را دوباره بررسی و تأیید کنید.');
 // The second statement audits only a new insertion in this transaction. A competing replay is a no-op.
 await db.batch([
   db.prepare(`INSERT INTO org_chart_publications(source_hash,revision,holders_json,created_by_user_id)
     SELECT ?,?,?,? WHERE (SELECT state FROM (${directorySql}))=? AND (SELECT ok FROM (${managerSql}))
     AND EXISTS(SELECT 1 FROM factory_users WHERE id=? AND display_name=? AND is_active=1)
     ON CONFLICT(source_hash) DO NOTHING`).bind(chartSource,revision,JSON.stringify(holders),actor.id,state,factoryManagerPersonnelId,ownerAccountId,holders.owner.name),
   db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
     SELECT ?,'org-chart','publish_chart','org_chart_publication',?,'چارت سازمانی مصوب ثبت شد','{}',?,?,? WHERE changes()=1`)
     .bind(randomUUID(),chartSource,JSON.stringify({revision,positions:approvedSlots.length}),actor.id,actor.displayName),
 ]);
 const saved=await readChart(db);
 if(saved?.revision!==revision)conflict('اطلاعات چارت تغییر کرده است. پیش‌نمایش تازه بگیرید.');
 return saved;
}
