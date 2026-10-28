import {validReportDate} from './daily-work-report.mjs';
export async function readManagerDailyLog(db,{date,cursor='',kind='all'}){
 if(!validReportDate(date)||!['all','audit','sms'].includes(kind))throw Error('INVALID_LOG_FILTER');
 let after=null;if(cursor){try{after=JSON.parse(cursor);if(!Array.isArray(after)||after.length!==2||after.some(x=>typeof x!=='string'||x.length>400)||!Number.isFinite(Date.parse(after[0])))throw Error();}catch{throw Error('INVALID_LOG_CURSOR');}}
 const tables=new Set((await db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all()).results.map(r=>r.name));
 const parts=[];
 if(kind!=='sms'&&tables.has('audit_events'))parts.push("SELECT 'audit:'||id AS id,'audit' AS source,area,action,entity_id AS reference,created_by_name AS actor,'recorded' AS status,created_at AS stamp FROM audit_events");
 if(kind!=='audit'&&tables.has('daily_report_reminders'))parts.push("SELECT 'reminder:'||id AS id,'sms' AS source,'daily-reports' AS area,'daily-reminder' AS action,report_date AS reference,'' AS actor,status,COALESCE(NULLIF(finished_at,''),attempted_at) AS stamp FROM daily_report_reminders");
 if(kind!=='audit'&&tables.has('purchase_request_history'))parts.push("SELECT 'purchase:'||id AS id,'sms' AS source,'purchase' AS area,action,purchase_request_id AS reference,created_by_name AS actor,CASE WHEN comment='اطلاع ارسال شد' THEN 'accepted' ELSE 'unconfirmed' END AS status,created_at AS stamp FROM purchase_request_history WHERE action IN ('sms_manager','sms_buyer')");
 if(kind!=='audit'&&tables.has('purchase_stage_reminder_events'))parts.push("SELECT 'purchase-stage:'||id AS id,'sms' AS source,'purchase' AS area,'purchase-stage-reminder' AS action,request_id AS reference,'' AS actor,status,created_at AS stamp FROM purchase_stage_reminder_events");
 if(!parts.length)return{rows:[],nextCursor:null};
 const end=new Date(Date.parse(date+'T00:00:00+03:30')+86400000).toISOString();
 const page=(await db.prepare(`WITH source AS (${parts.join(' UNION ALL ')}), normalized AS (SELECT *,strftime('%Y-%m-%dT%H:%M:%fZ',stamp) AS createdAt FROM source) SELECT id,source,area,action,reference,actor,status,createdAt FROM normalized WHERE julianday(createdAt)>=julianday(?) AND julianday(createdAt)<julianday(?) ${after?'AND (createdAt<? OR (createdAt=? AND id<?))':''} ORDER BY createdAt DESC,id DESC LIMIT 101`).bind(date+'T00:00:00+03:30',end,...(after?[after[0],after[0],after[1]]:[])).all()).results;
 // Deliberately omit arbitrary summaries, SMS payloads, numbers, provider responses and before/after data.
 const rows=page.slice(0,100),last=rows.at(-1);return{rows,nextCursor:page.length>100?JSON.stringify([last.createdAt,last.id]):null};
}
