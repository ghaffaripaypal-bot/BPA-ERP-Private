import { parseIntegerInput } from '../app/lib/integer-input.mjs';

const uniqueMachineName = `(SELECT COUNT(*) FROM master_definitions m
  WHERE m.category='machine' AND m.is_active=1 AND m.name=machine.name)=1`;

// A row belongs to the stable master IDs. Save retains the original labels in
// its revision even if a definition is renamed, archived or removed later.
export async function readInjectionChangeovers(db) {
  return (await db.prepare(`
    SELECT c.machine_id machineId, machine.name machineCode, machine.name machineName,
      machine.code machineDefinitionCode, c.mold_id moldId, mold.code moldCode, mold.name moldName,
      c.remove_minutes removeMinutes, c.setup_minutes setupMinutes, c.revision,
      c.created_at updatedAt, c.actor_name updatedByName
    FROM injection_changeover_times c
    JOIN master_definitions machine ON machine.id=c.machine_id AND machine.category='machine' AND machine.is_active=1
    JOIN master_definitions mold ON mold.id=c.mold_id AND mold.category='mold' AND mold.is_active=1
    WHERE ${uniqueMachineName}
      AND c.revision=(SELECT MAX(revision) FROM injection_changeover_times
        WHERE machine_id=c.machine_id AND mold_id=c.mold_id)
    ORDER BY machine.name, mold.code, c.mold_id
  `).all()).results;
}

export async function readInjectionChangeoverDefinitions(db) {
  const { results } = await db.prepare(`
    SELECT id, category, code, name FROM master_definitions machine
    WHERE category IN ('machine','mold') AND is_active=1
      AND (category='mold' OR ${uniqueMachineName})
    ORDER BY category, name, code, id
  `).all();
  return {
    machines: results.filter(definition => definition.category === 'machine'),
    molds: results.filter(definition => definition.category === 'mold'),
  };
}

function textField(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 160) throw Error('INJECTION_CHANGEOVER_INVALID');
  return value.trim();
}

function integerField(value) {
  if (typeof value !== 'string' && typeof value !== 'number') throw Error('INJECTION_CHANGEOVER_INVALID');
  const parsed = parseIntegerInput(value);
  if (!parsed.valid || parsed.empty) throw Error('INJECTION_CHANGEOVER_INVALID');
  return parsed.value;
}

export async function saveInjectionChangeover(db, input, actor) {
  const machineId = textField(input?.machineId);
  const machineDefinitionCode = textField(input.machineDefinitionCode);
  const moldId = textField(input.moldId);
  const moldCode = textField(input.moldCode);
  const removeMinutes = integerField(input.removeMinutes);
  const setupMinutes = integerField(input.setupMinutes);
  const expectedRevision = integerField(input.expectedRevision);
  if (!Number.isSafeInteger(expectedRevision + 1)) throw Error('INJECTION_CHANGEOVER_INVALID');

  // One compare-and-append statement fences concurrent edits and account,
  // category, active status and code changes since the form was opened.
  const row = await db.prepare(`
    INSERT INTO injection_changeover_times (
      machine_id, machine_definition_code, machine_name, mold_id, mold_code, mold_name,
      remove_minutes, setup_minutes, revision, actor_user_id, actor_name
    )
    SELECT machine.id, machine.code, machine.name, mold.id, mold.code, mold.name, ?, ?, ?, ?, ?
    FROM master_definitions machine CROSS JOIN master_definitions mold
    WHERE machine.id=? AND machine.code=? AND machine.category='machine' AND machine.is_active=1
      AND mold.id=? AND mold.code=? AND mold.category='mold' AND mold.is_active=1
      AND ${uniqueMachineName}
      AND EXISTS(SELECT 1 FROM factory_users WHERE id=? AND is_active=1)
      AND COALESCE((SELECT MAX(revision) FROM injection_changeover_times
        WHERE machine_id=machine.id AND mold_id=mold.id),0)=?
    RETURNING machine_id machineId, machine_name machineCode, machine_name machineName,
      machine_definition_code machineDefinitionCode, mold_id moldId, mold_code moldCode, mold_name moldName,
      remove_minutes removeMinutes, setup_minutes setupMinutes, revision, created_at updatedAt, actor_name updatedByName
  `).bind(removeMinutes, setupMinutes, expectedRevision + 1, actor.id, actor.displayName,
    machineId, machineDefinitionCode, moldId, moldCode, actor.id, expectedRevision).first();
  if (!row) throw Error('INJECTION_CHANGEOVER_CONFLICT');
  return row;
}
