import { factoryManagerAccountId, ownerAccountId } from './factory-hr-approval.mjs';
import { isFactoryManager, isSystemOwner } from './system-access.mjs';

export const moduleCancellationScope = 'module:cancel-own';
export const moduleCancellationAction = 'cancel-own-registration';
const aziziId = 'usr-azizi';

export const isModuleCancellationActor = user => user?.id === aziziId;
export function canMonitorModuleCancellations(user) {
  return (user?.id === ownerAccountId && isSystemOwner(user)) ||
    (user?.id === factoryManagerAccountId && isFactoryManager(user));
}

export function activeModuleRecordSql(id) {
  return `NOT EXISTS (
    SELECT 1 FROM record_operation_details cancellation
    WHERE cancellation.record_id=${id} AND cancellation.record_type='module'
    AND CASE WHEN json_valid(cancellation.details_json)
      THEN json_extract(cancellation.details_json,'$.moduleCancellation.status')='cancelled' ELSE 0 END
  )`;
}

export async function moduleCreatorQuery(db) {
  const legacyKeys = await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='module_request_keys'").first();
  return `SELECT entity_id AS recordId,user_id AS userId FROM operation_requests WHERE scope='module:create'
    ${legacyKeys ? 'UNION ALL SELECT record_id,user_id FROM module_request_keys' : ''}
    UNION ALL SELECT entity_id,created_by_user_id FROM audit_events
      WHERE area='production' AND entity_type='module' AND action='create_statistics'`;
}

export async function aziziModuleRegistrations(db, ids) {
  if (!ids.length) return new Set();
  const evidence = await moduleCreatorQuery(db);
  const {results} = await db.prepare(`SELECT recordId FROM (${evidence})
    WHERE recordId IN (SELECT value FROM json_each(?))
    GROUP BY recordId HAVING COUNT(DISTINCT userId)=1 AND MIN(userId)=?`)
    .bind(JSON.stringify(ids),aziziId).all();
  return new Set(results.map(row=>row.recordId));
}
