import {isInjectionExecutor} from './injection-workflow-policy.mjs';
const DAY=86400000;
export function injectionStatsEditWindow(user,record,now=Date.now()) {
 const raw=String(record?.createdAt??record?.created_at??'');
 const created=Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/.test(raw)?raw:raw.replace(' ','T')+'Z');
 const owner=record?.createdByUserId??record?.created_by_user_id;
 const type=record?.formType??record?.form_type;
 return {allowed:isInjectionExecutor(user)&&owner===user.id&&type==='injection'&&Number.isFinite(created)&&now>=created&&now<created+DAY,expiresAt:Number.isFinite(created)?new Date(created+DAY).toISOString():''};
}
