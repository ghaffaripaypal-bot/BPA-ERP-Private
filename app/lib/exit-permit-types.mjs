import { OperationError } from './operation-state.mjs';

export const DEFAULT_EXIT_PERMIT_TYPES = Object.freeze([
  { id: 'EXITTYPE-PRODUCT', code: 'PRODUCT', name: 'محصول', requiresReturn: 0, sortOrder: 10 },
  { id: 'EXITTYPE-LOAN', code: 'LOAN', name: 'امانی', requiresReturn: 1, sortOrder: 20 },
  { id: 'EXITTYPE-REPAIR', code: 'REPAIR', name: 'تعمیر', requiresReturn: 1, sortOrder: 30 },
]);

const fail = (message, status = 400) => {
  throw new OperationError(message, status);
};

export async function ensureExitPermitTypeSchema(db) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS exit_permit_types (
        id TEXT PRIMARY KEY NOT NULL,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        requires_return INTEGER NOT NULL DEFAULT 0 CHECK(requires_return IN (0,1)),
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
        created_by_user_id TEXT NOT NULL DEFAULT 'system',
        created_by_name TEXT NOT NULL DEFAULT 'سیستم',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS exit_permit_removed_seeds (
        id TEXT PRIMARY KEY NOT NULL,
        removed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();
  const removedRows = (
    await db.prepare('SELECT id FROM exit_permit_removed_seeds').all()
  ).results || [];
  const removed = new Set(removedRows.map((row) => String(row.id)));
  const toSeed = DEFAULT_EXIT_PERMIT_TYPES.filter((seed) => !removed.has(seed.id));
  if (toSeed.length) {
    await db.batch(
      toSeed.map((seed) =>
        db
          .prepare(
            `INSERT OR IGNORE INTO exit_permit_types (id, code, name, requires_return, sort_order)
             VALUES (?, ?, ?, ?, ?)`
          )
          .bind(seed.id, seed.code, seed.name, seed.requiresReturn, seed.sortOrder)
      )
    );
  }
}

export async function listExitPermitTypes(db, { activeOnly = false } = {}) {
  await ensureExitPermitTypeSchema(db);
  const where = activeOnly ? 'WHERE is_active = 1' : '';
  const rows = (
    await db
      .prepare(
        `SELECT id, code, name, requires_return AS requiresReturn, sort_order AS sortOrder,
                is_active AS isActive, created_by_name AS createdByName,
                created_at AS createdAt, updated_at AS updatedAt
         FROM exit_permit_types ${where}
         ORDER BY sort_order, name, code`
      )
      .all()
  ).results;
  return rows.map((row) => ({
    ...row,
    requiresReturn: Number(row.requiresReturn) === 1,
    isActive: Number(row.isActive) === 1,
    sortOrder: Number(row.sortOrder || 0),
  }));
}

export async function saveExitPermitType(db, user, payload) {
  await ensureExitPermitTypeSchema(db);
  const id = typeof payload.id === 'string' ? payload.id.trim() : '';
  const code = String(payload.code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
  const name = String(payload.name || '').trim();
  if (!code || code.length > 40) fail('کد یکتای نوع خروج (لاتین، حداکثر ۴۰ نویسه) الزامی است.');
  if (!name || name.length > 100) fail('عنوان فارسی نوع خروج (حداکثر ۱۰۰ نویسه) الزامی است.');
  const requiresReturn = payload.requiresReturn === true || payload.requiresReturn === 1 || payload.requiresReturn === '1' ? 1 : 0;
  const rawSort = String(payload.sortOrder ?? '').trim();
  let sortOrder = Number(rawSort);
  if (!rawSort || !Number.isFinite(sortOrder)) {
    const last = await db.prepare('SELECT MAX(sort_order) AS maxOrder FROM exit_permit_types').first();
    sortOrder = Number(last?.maxOrder || 0) + 10;
  } else {
    sortOrder = Math.max(0, Math.round(sortOrder));
  }
  const duplicate = await db
    .prepare('SELECT id FROM exit_permit_types WHERE code = ? AND id <> ?')
    .bind(code, id || '')
    .first();
  if (duplicate) fail(`کد «${code}» قبلاً برای نوع خروج دیگری ثبت شده است.`, 409);

  if (id) {
    const before = await db
      .prepare('SELECT id, code, name, requires_return AS requiresReturn, sort_order AS sortOrder, is_active AS isActive FROM exit_permit_types WHERE id = ?')
      .bind(id)
      .first();
    if (!before) fail('نوع خروج انتخاب‌شده پیدا نشد.', 404);
    await db.batch([
      db
        .prepare(
          `UPDATE exit_permit_types
           SET code = ?, name = ?, requires_return = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(code, name, requiresReturn, sortOrder, id),
      db
        .prepare(
          `INSERT INTO audit_events(id, area, action, entity_type, entity_id, summary, before_data, after_data, created_by_user_id, created_by_name)
           VALUES (?, 'master_data', 'update', 'exit_permit_type', ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          `AUD-${crypto.randomUUID()}`,
          id,
          `ویرایش نوع مجوز خروج «${name}»`,
          JSON.stringify(before),
          JSON.stringify({ code, name, requiresReturn: Boolean(requiresReturn), sortOrder }),
          user.id,
          user.displayName
        ),
    ]);
    return id;
  }

  const newId = `EXITTYPE-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;
  await db.batch([
    db
      .prepare(
        `INSERT INTO exit_permit_types (id, code, name, requires_return, sort_order, is_active, created_by_user_id, created_by_name)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .bind(newId, code, name, requiresReturn, sortOrder, user.id, user.displayName),
    db
      .prepare(
        `INSERT INTO audit_events(id, area, action, entity_type, entity_id, summary, before_data, after_data, created_by_user_id, created_by_name)
         VALUES (?, 'master_data', 'create', 'exit_permit_type', ?, ?, '{}', ?, ?, ?)`
      )
      .bind(
        `AUD-${crypto.randomUUID()}`,
        newId,
        `افزودن نوع مجوز خروج «${name}»`,
        JSON.stringify({ code, name, requiresReturn: Boolean(requiresReturn), sortOrder }),
        user.id,
        user.displayName
      ),
  ]);
  return newId;
}

export async function setExitPermitTypeActive(db, user, id, isActive) {
  await ensureExitPermitTypeSchema(db);
  const cleanId = String(id || '').trim();
  if (!cleanId) fail('شناسه نوع خروج الزامی است.');
  const before = await db
    .prepare('SELECT id, code, name, is_active AS isActive FROM exit_permit_types WHERE id = ?')
    .bind(cleanId)
    .first();
  if (!before) fail('نوع خروج انتخاب‌شده پیدا نشد.', 404);
  const active = isActive ? 1 : 0;
  await db.batch([
    db
      .prepare('UPDATE exit_permit_types SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .bind(active, cleanId),
    db
      .prepare(
        `INSERT INTO audit_events(id, area, action, entity_type, entity_id, summary, before_data, after_data, created_by_user_id, created_by_name)
         VALUES (?, 'master_data', 'set_active', 'exit_permit_type', ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        `AUD-${crypto.randomUUID()}`,
        cleanId,
        active ? `فعال‌سازی نوع مجوز خروج «${before.name}»` : `غیرفعال‌سازی نوع مجوز خروج «${before.name}»`,
        JSON.stringify(before),
        JSON.stringify({ isActive: Boolean(active) }),
        user.id,
        user.displayName
      ),
  ]);
}

export async function deleteExitPermitType(db, user, id) {
  await ensureExitPermitTypeSchema(db);
  const cleanId = String(id || '').trim();
  if (!cleanId) fail('شناسه نوع خروج الزامی است.');
  const existing = await db
    .prepare('SELECT id, code, name, requires_return AS requiresReturn FROM exit_permit_types WHERE id = ?')
    .bind(cleanId)
    .first();
  if (!existing) fail('نوع خروج موردنظر پیدا نشد.', 404);
  const statements = [];
  if (DEFAULT_EXIT_PERMIT_TYPES.some((seed) => seed.id === cleanId)) {
    statements.push(
      db.prepare('INSERT OR IGNORE INTO exit_permit_removed_seeds (id) VALUES (?)').bind(cleanId)
    );
  }
  statements.push(
    db.prepare('DELETE FROM exit_permit_types WHERE id = ?').bind(cleanId),
    db
      .prepare(
        `INSERT INTO audit_events(id, area, action, entity_type, entity_id, summary, before_data, after_data, created_by_user_id, created_by_name)
         VALUES (?, 'master_data', 'delete', 'exit_permit_type', ?, ?, ?, '{}', ?, ?)`
      )
      .bind(
        `AUD-${crypto.randomUUID()}`,
        cleanId,
        `حذف نوع مجوز خروج «${existing.name}»`,
        JSON.stringify(existing),
        user.id,
        user.displayName
      )
  );
  await db.batch(statements);
}
