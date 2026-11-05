import {reportInstantIso} from './report-time.mjs';
// Public DTO names backed by SQLite CURRENT_TIMESTAMP / server ISO writes.
// Business days, revision tokens and archived JSON are deliberately excluded.
const fields=new Set(['createdAt','updatedAt','submittedAt','approvedAt','requestedAt','receivedAt','dispatchedAt','completedAt','cancelledAt','sentAt','readAt','seenAt','qcAt','deletedAt','editedAt','lastActiveAt','expiresAt','revokedAt']);
const opaque=new Set(['before','after','beforeData','afterData','metadata','operationDetails','details','payload']);
export function eventWireTime(value){
 if(Array.isArray(value))return value.map(eventWireTime);
 if(!value||typeof value!=='object')return value;
 return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,opaque.has(key)?item:fields.has(key)&&typeof item==='string'&&item?reportInstantIso(item):eventWireTime(item)]));
}
export async function eventTimeResponse(response){
 if(!response.body||!/^application\/json\b/i.test(response.headers.get('content-type')||''))return response;
 const value=eventWireTime(await response.json()),headers=new Headers(response.headers);headers.delete('content-length');
 return new Response(JSON.stringify(value),{status:response.status,statusText:response.statusText,headers});
}
