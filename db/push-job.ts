import {listPushCandidates} from './push';
import {collectPushWork,deliverPushWork} from './push-outbox.mjs';
export async function runPushCycle(db:D1Database,send:(subscription:unknown,payload:string,options:unknown)=>Promise<unknown>){
 const users=await db.prepare('SELECT DISTINCT s.user_id AS id FROM push_subscriptions s JOIN factory_users u ON u.id=s.user_id WHERE s.enabled=1 AND u.is_active=1').all<{id:string}>();
 for(const user of users.results)await collectPushWork(db,[{userId:user.id,notices:await listPushCandidates(user.id)}]);
 await deliverPushWork(db,{candidates:listPushCandidates,send,limit:4});
 // Keep recent receipts for diagnostics; do not delete dedupe history or pending leases.
 await db.prepare("DELETE FROM push_outbox WHERE status IN ('sent','failed','expired') AND event_id IN (SELECT id FROM push_events WHERE expires_at<?)").bind(Date.now()-30*86400000).run();
}
