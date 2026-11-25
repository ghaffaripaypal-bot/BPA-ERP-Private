export const eventLifetime = 24 * 60 * 60 * 1000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validNativeId = value => typeof value === 'string' && uuid.test(value);
export const validNativeToken = value => typeof value === 'string' && /^[A-Za-z0-9_:-]{20,4096}$/.test(value);

export async function nativeDevice(db, installationId, userId, sessionId) {
  return db.prepare('SELECT id FROM android_push_devices WHERE installation_id=? AND user_id=? AND session_id=?')
    .bind(installationId, userId, sessionId).first();
}

export async function saveNativeDevice(db, { installationId, token, userId, sessionId, baseline, now = Date.now() }) {
  const nextId = crypto.randomUUID();
  const statements = [
    // Changing account invalidates the previous binding and its queued notices.
    db.prepare('DELETE FROM android_push_devices WHERE installation_id=? AND user_id<>?')
      .bind(installationId, userId),
    db.prepare(`INSERT INTO android_push_devices(id,installation_id,user_id,session_id,token,enrolled_at)
      SELECT ?,?,s.user_id,s.id,?,? FROM app_sessions s JOIN factory_users u ON u.id=s.user_id
      WHERE s.id=? AND s.user_id=? AND s.revoked_at='' AND s.expires_at>CURRENT_TIMESTAMP AND u.is_active=1
      ON CONFLICT(installation_id) DO UPDATE SET token=excluded.token,session_id=excluded.session_id
      WHERE android_push_devices.user_id=excluded.user_id`)
      .bind(nextId, installationId, token, now, sessionId, userId)
  ];
  for (const notice of baseline) {
    statements.push(db.prepare(`INSERT OR IGNORE INTO android_push_events(id,device_id,user_id,notice_key,category,expires_at,status)
      SELECT ?,id,user_id,?,?,?,'suppressed' FROM android_push_devices WHERE id=?`)
      .bind(crypto.randomUUID(), notice.key, notice.category, now + eventLifetime, nextId));
  }
  await db.batch(statements);
  return nativeDevice(db, installationId, userId, sessionId);
}

export async function renewNativeDevice(db, { installationId, token, userId, sessionId }) {
  return db.prepare(`UPDATE android_push_devices SET token=?, session_id=?
    WHERE installation_id=? AND user_id=? AND EXISTS (SELECT 1 FROM app_sessions s
      JOIN factory_users u ON u.id=s.user_id AND u.is_active=1
      WHERE s.id=? AND s.user_id=? AND s.revoked_at='' AND s.expires_at>CURRENT_TIMESTAMP)
    RETURNING id`).bind(token, sessionId, installationId, userId, sessionId, userId).first();
}

export async function removeNativeDevice(db, installationId, userId, sessionId) {
  await db.prepare('DELETE FROM android_push_devices WHERE installation_id=? AND user_id=? AND session_id=?')
    .bind(installationId, userId, sessionId).run();
}

export async function collectNativeWork(db, userId, notices, now = Date.now()) {
  for (const notice of notices) {
    const devices = await db.prepare(`SELECT d.id FROM android_push_devices d
      JOIN app_sessions s ON s.id=d.session_id AND s.user_id=d.user_id AND s.revoked_at=''
      LEFT JOIN push_preferences p ON p.user_id=d.user_id
      WHERE d.user_id=? AND (?=1 OR COALESCE(CASE WHEN ?='approval' THEN p.approval ELSE p.action END,1)=1)`)
      .bind(userId, Number(Boolean(notice.kind)), notice.category).all();
    if (devices.results.length) {
      await db.batch(devices.results.map(({ id }) => db.prepare(`INSERT OR IGNORE INTO android_push_events
        (id,device_id,user_id,notice_key,category,expires_at,status)
        SELECT ?,id,user_id,?,?,?,'pending' FROM android_push_devices WHERE id=?`)
        .bind(crypto.randomUUID(), notice.key, notice.category, now + eventLifetime, id)));
    }
  }
}

function nativeEventQuery() {
  return `SELECT e.*,d.token,COALESCE(CASE WHEN e.category='approval' THEN p.approval ELSE p.action END,1) AS legacy_allowed FROM android_push_events e
    JOIN android_push_devices d ON d.id=e.device_id AND d.user_id=e.user_id
    JOIN app_sessions s ON s.id=d.session_id AND s.user_id=e.user_id AND s.revoked_at=''
    JOIN factory_users u ON u.id=e.user_id AND u.is_active=1
    LEFT JOIN push_preferences p ON p.user_id=e.user_id
    WHERE e.id=? AND e.expires_at>?`;
}

export async function resolveNativeEvent(db, eventId, userId, candidates, now = Date.now()) {
  const event = await db.prepare(nativeEventQuery() + " AND e.user_id=? AND e.status IN ('sent','pending') AND e.attempts>0")
    .bind(eventId, now, userId).first();
  if (!event) return null;
  const visible = await candidates(userId);
  const notice = visible.find(notice => notice.key === event.notice_key && notice.category === event.category);
  return notice && (notice.kind || event.legacy_allowed) ? notice.target : null;
}

export async function deliverNativeWork(db, { send, candidates, now = Date.now(), limit = 4 }) {
  const pending = await db.prepare(`SELECT id FROM android_push_events WHERE status='pending'
    AND retry_at<=? AND lease_until<=? AND attempts<5 ORDER BY retry_at,rowid LIMIT ?`).bind(now, now, limit).all();
  for (const { id } of pending.results) {
    const owner = crypto.randomUUID();
    const claimed = await db.prepare(`UPDATE android_push_events SET lease_owner=?,lease_until=?,attempts=attempts+1
      WHERE id=? AND status='pending' AND lease_until<=? AND retry_at<=? AND attempts<5 RETURNING attempts`)
      .bind(owner, now + 60000, id, now, now).first();
    if (!claimed) continue;
    const finish = (status, retry = 0) => db.prepare(`UPDATE android_push_events
      SET status=?,retry_at=?,lease_until=0,lease_owner='' WHERE id=? AND lease_owner=?`)
      .bind(status, retry, id, owner).run();
    try {
      const event = await db.prepare(nativeEventQuery()).bind(id, now).first();
      const visible = event ? await candidates(event.user_id) : [];
      const target = event && visible.find(item => item.category === event.category && item.key === event.notice_key);
      if (!target || (!target.kind && !event.legacy_allowed)) {
        await finish('expired');
        continue;
      }
      const active = await db.prepare(nativeEventQuery()).bind(id, now).first();
      if (!active || (!target.kind && !active.legacy_allowed) || active.token !== event.token || active.lease_owner !== owner) {
        await finish('pending', now + 30000);
        continue;
      }
      await send(event.token, { eventId: id, category: event.category, bindingId: event.device_id, ...(target.kind ? { kind: target.kind } : {}) },
        Math.min(3600, Math.max(1, Math.floor((event.expires_at - now) / 1000))));
      await finish('sent');
    } catch (error) {
      if (error?.code === 'FCM_UNREGISTERED') {
        // A token may rotate while this attempt is in progress. Retire only the rejected token.
        if (error.token) await db.prepare(`DELETE FROM android_push_devices
          WHERE token=? AND id=(SELECT device_id FROM android_push_events WHERE id=? AND lease_owner=?)`)
          .bind(error.token, id, owner).run();
        await finish('failed');
      } else if (error?.code === 'FCM_REJECTED' || claimed.attempts >= 5) {
        await finish('failed');
      } else {
        await finish('pending', now + Math.min(3600000, 30000 * 2 ** claimed.attempts));
      }
    }
  }
}
