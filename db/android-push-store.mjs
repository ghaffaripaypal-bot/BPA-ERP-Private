export const eventLifetime = 24 * 60 * 60 * 1000;
const selfTestLifetime = 10 * 60 * 1000;
const selfTestPrefix = 'native-self-test:';
const selfTestPattern = selfTestPrefix + '%';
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

function isSelfTestNotice(notice) {
  if (!notice?.key || !notice.target.startsWith('/?')) return false;
  const params = new URLSearchParams(notice.target.slice(2));
  const view = params.get('view');
  return notice.category === 'approval'
    ? ['leave', 'purchase', 'injection-plan'].includes(view) && Boolean(params.get(view === 'purchase' ? 'request' : 'task'))
    : notice.category === 'action' && view === 'tasks' && Boolean(params.get('taskId'));
}

async function sessionDigest(sessionId) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessionId));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function queueNativeSelfTest(db, { installationId, userId, sessionId, notices, now = Date.now() }) {
  const choices = await db.prepare(`SELECT COALESCE(p.approval,1) AS approval, COALESCE(p.action,1) AS action
    FROM factory_users u LEFT JOIN push_preferences p ON p.user_id=u.id WHERE u.id=? AND u.is_active=1`).bind(userId).first();
  const notice = choices && notices.find(item => isSelfTestNotice(item) && (item.kind || choices[item.category]));
  if (!notice) return null;
  const id = crypto.randomUUID();
  // This receipt is independent from the canonical source's ordinary delivery history.
  const key = `${selfTestPrefix}${await sessionDigest(sessionId)}:${id}:${notice.key}`;
  return db.prepare(`INSERT INTO android_push_events(id,device_id,user_id,notice_key,category,expires_at,status)
    SELECT ?,d.id,d.user_id,?,?,?,'pending' FROM android_push_devices d
    JOIN app_sessions s ON s.id=d.session_id AND s.user_id=d.user_id
    JOIN factory_users u ON u.id=d.user_id AND u.is_active=1
    WHERE d.installation_id=? AND d.user_id=? AND d.session_id=? AND s.revoked_at='' AND s.expires_at>CURRENT_TIMESTAMP
    AND NOT EXISTS (SELECT 1 FROM android_push_events e WHERE e.user_id=d.user_id AND e.notice_key LIKE ? AND e.expires_at>?)
    RETURNING id`).bind(id, key, notice.category, now + selfTestLifetime, installationId, userId, sessionId, selfTestPattern, now).first();
}

function nativeEventQuery() {
  return `SELECT e.*,d.token,d.session_id,s.expires_at>CURRENT_TIMESTAMP AS active_session,
    COALESCE(CASE WHEN e.category='approval' THEN p.approval ELSE p.action END,1) AS legacy_allowed FROM android_push_events e
    JOIN android_push_devices d ON d.id=e.device_id AND d.user_id=e.user_id
    JOIN app_sessions s ON s.id=d.session_id AND s.user_id=e.user_id AND s.revoked_at=''
    JOIN factory_users u ON u.id=e.user_id AND u.is_active=1
    LEFT JOIN push_preferences p ON p.user_id=e.user_id
    WHERE e.id=? AND e.expires_at>?`;
}

async function eventNotice(event, candidates, requestingSessionId) {
  if (!event) return null;
  const selfTest = event.notice_key.startsWith(selfTestPrefix);
  let sourceKey = event.notice_key;
  if (selfTest) {
    const [, fingerprint, , ...key] = sourceKey.split(':');
    if (!event.active_session || (requestingSessionId !== undefined && event.session_id !== requestingSessionId) ||
      fingerprint !== await sessionDigest(event.session_id)) return null;
    sourceKey = key.join(':');
  }
  const visible = await candidates(event.user_id, selfTest ? { selfTest: true } : undefined);
  const notice = visible.find(item => item.key === sourceKey && item.category === event.category);
  return notice && (notice.kind || event.legacy_allowed) && (!selfTest || isSelfTestNotice(notice)) ? notice : null;
}

export async function resolveNativeEvent(db, eventId, userId, candidates, now = Date.now(), sessionId = '') {
  const event = await db.prepare(nativeEventQuery() + " AND e.user_id=? AND e.status IN ('sent','pending') AND e.attempts>0")
    .bind(eventId, now, userId).first();
  return (await eventNotice(event, candidates, sessionId))?.target ?? null;
}

export async function deliverNativeWork(db, { send, candidates, now = Date.now(), limit = 4 }) {
  const pending = await db.prepare(`SELECT id,notice_key FROM android_push_events WHERE status='pending'
    AND retry_at<=? AND lease_until<=? AND attempts<CASE WHEN notice_key LIKE ? THEN 1 ELSE 5 END
    ORDER BY retry_at,rowid LIMIT ?`).bind(now, now, selfTestPattern, limit).all();
  for (const { id, notice_key } of pending.results) {
    const selfTest = notice_key.startsWith(selfTestPrefix);
    const owner = crypto.randomUUID();
    const claimed = await db.prepare(`UPDATE android_push_events SET lease_owner=?,lease_until=?,attempts=attempts+1
      WHERE id=? AND status='pending' AND lease_until<=? AND retry_at<=? AND attempts<? RETURNING attempts`)
      .bind(owner, now + 60000, id, now, now, selfTest ? 1 : 5).first();
    if (!claimed) continue;
    const finish = (status, retry = 0) => db.prepare(`UPDATE android_push_events
      SET status=?,retry_at=?,lease_until=0,lease_owner='' WHERE id=? AND lease_owner=?`)
      .bind(status, retry, id, owner).run();
    try {
      const event = await db.prepare(nativeEventQuery()).bind(id, now).first();
      const target = await eventNotice(event, candidates);
      if (!target) {
        await finish('expired');
        continue;
      }
      const active = await db.prepare(nativeEventQuery()).bind(id, now).first();
      if (!active || (!target.kind && !active.legacy_allowed) || active.token !== event.token || active.lease_owner !== owner ||
          (selfTest && (!active.active_session || active.session_id !== event.session_id))) {
        if (selfTest) await finish('expired');
        else await finish('pending', now + 30000);
        continue;
      }
      await send(event.token, { eventId: id, category: event.category, bindingId: event.device_id, ...(target.kind ? { kind: target.kind } : {}) },
        Math.min(3600, Math.max(1, Math.floor((event.expires_at - now) / 1000))));
      await finish('sent');
    } catch (error) {
      if (selfTest) {
        await finish('failed');
      } else if (error?.code === 'FCM_UNREGISTERED') {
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
