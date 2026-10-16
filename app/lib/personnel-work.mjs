import {actualDateError} from './factory-integrity.mjs';
export const canRecordPersonnelWork = user => ['usr-azizi','usr-yazdan','usr-milad-zamani','usr-rostami'].includes(user?.id);
export async function workRecordData(d1) {
 const personnel=(await d1.prepare('SELECT id,full_name AS fullName,personnel_no AS personnelNo FROM personnel WHERE is_active=1 ORDER BY CAST(personnel_no AS INTEGER),full_name').all()).results;
 const rows=(await d1.prepare('SELECT id,personnel_name AS personnelName,work_type AS workType,work_date AS workDate,start_time AS startTime,end_time AS endTime,minutes,notes,created_by_name AS createdByName FROM personnel_work_records ORDER BY work_date DESC,created_at DESC').all()).results;
 return {personnel,rows};
}
export async function saveWorkRecord(d1,user,input) {
 const date=String(input.workDate||'').trim(),type=String(input.workType||''),start=String(input.startTime||''),end=String(input.endTime||''),notes=String(input.notes||'').trim();
 const invalid=actualDateError(date);if(invalid)throw Error(invalid);
 if(!['overtime','mission'].includes(type)||![start,end].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))throw Error('نوع کارکرد و ساعت‌ها معتبر نیستند.');
 const toMinutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));const minutes=toMinutes(end)-toMinutes(start);
 if(minutes<=0||notes.length<3||notes.length>1000)throw Error('پایان باید بعد از شروع باشد و شرح کار وارد شود.');
 const person=await d1.prepare('SELECT id,full_name AS name FROM personnel WHERE id=? AND is_active=1').bind(String(input.personnelId||'')).first();if(!person)throw Error('پرسنل فعال را انتخاب کنید.');
 const key=String(input.requestKey||'');if(!/^[a-zA-Z0-9-]{16,80}$/.test(key))throw Error('شناسه ثبت معتبر نیست.');
 const prior=await d1.prepare('SELECT * FROM personnel_work_records WHERE request_key=?').bind(key).first();
 if(prior){if(prior.created_by_user_id!==user.id||prior.personnel_id!==person.id||prior.work_type!==type||prior.work_date!==date||prior.start_time!==start||prior.end_time!==end||prior.notes!==notes)throw Error('شناسه ثبت با اطلاعات متفاوت تکرار شده است.');return;}
 const id='PWORK-'+crypto.randomUUID();
 await d1.batch([d1.prepare('INSERT INTO personnel_work_records(id,personnel_id,personnel_name,work_type,work_date,start_time,end_time,minutes,notes,request_key,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,person.id,person.name,type,date,start,end,minutes,notes,key,user.id,user.displayName),d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name) VALUES(?,'personnel','record_work','personnel_work',?,'ثبت کارکرد؛ بدون محاسبه خودکار حقوق',?,?,?)`).bind(crypto.randomUUID(),id,JSON.stringify({personnelId:person.id,type,date,start,end,minutes,notes}),user.id,user.displayName)]);
}
