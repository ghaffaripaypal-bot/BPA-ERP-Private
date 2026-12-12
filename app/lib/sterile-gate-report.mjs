import {exitPermitCapabilities} from './exit-permits-access.mjs';
import {sterileGateIdentity,sterileMovementIdentity} from './sterile-gate-identity.mjs';

export {sterileMovementIdentity};

// Only fixed, internal field names enter these expressions. A bad historical
// document must not break the rest of the report or imply a gate crossing.
const link=key=>`CASE WHEN j.type='object' THEN json_extract(j.value,'$.${key}') END`;
const detail=(alias,key)=>`CASE WHEN json_valid(${alias}.details_json) THEN json_extract(${alias}.details_json,'$.${key}') END`;

export async function sterileGateReportSql(db,user) {
 // Older reporting databases predate permits. Never create tables in a reader.
 const permits=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='exit_permit_history'").first();
 if(!permits)return 'SELECT NULL AS dispatch_id,NULL AS movement_id,NULL AS actualExitAt,NULL AS gatePermitNo,NULL AS gateActorName WHERE 0';
 const {canView,canSeeAll}=exitPermitCapabilities(user);
 const showPermit=canView && canSeeAll;
 // Both sides of the link must agree. Group before the outer join so ambiguous
 // events never multiply the quantity or create a second cardex row.
 return `SELECT d.id AS dispatch_id, m.id AS movement_id, p.actual_exit_at AS actualExitAt,
    ${showPermit?'p.permit_no':'NULL'} AS gatePermitNo,
    ${showPermit?'p.gate_actor_name':'NULL'} AS gateActorName
   FROM exit_permit_history h
   JOIN exit_permits p ON p.id=h.permit_id AND p.status='exited' AND p.requires_return=0
    AND p.gate_actor_id=h.actor_user_id AND p.actual_exit_at<>''
    AND p.actual_exit_at=${detail('h','actualExitAt')}
   JOIN json_each(CASE WHEN json_valid(h.details_json) THEN h.details_json ELSE '{}' END,'$.sterileLinks') j
   JOIN exit_permit_items l ON l.permit_id=p.id AND l.id=${link('lineId')}
   JOIN inventory_movements m ON m.id=l.out_movement_id AND m.id=${link('movementId')}
   JOIN sterile_dispatches d ON d.id=${link('dispatchId')} AND d.dispatch_no=${link('dispatchNo')}
    AND d.dispatch_date=${link('dispatchDate')} AND d.dispatch_time=${link('dispatchTime')}
   JOIN sterile_dispatch_events e ON e.dispatch_id=d.id AND e.event_type='gate_exit'
    AND e.created_by_user_id=p.gate_actor_id AND p.id=${detail('e','permitId')}
    AND p.permit_no=${detail('e','permitNo')} AND l.id=${detail('e','lineId')}
    AND m.id=${detail('e','movementId')} AND p.actual_exit_at=${detail('e','actualExitAt')}
   WHERE h.stage='gate' AND h.action='gate_exit' AND ${sterileGateIdentity}
   GROUP BY d.id HAVING count(*)=1`;
}
