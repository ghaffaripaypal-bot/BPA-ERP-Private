import { getD1 } from ".";
import type { AuthUser } from "./auth";

export async function ensureAuditSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY NOT NULL, area TEXT NOT NULL, action TEXT NOT NULL,
      entity_type TEXT NOT NULL, entity_id TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL,
      before_data TEXT NOT NULL DEFAULT '{}', after_data TEXT NOT NULL DEFAULT '{}',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_audit_report_created_id ON audit_events(created_at DESC,id DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_audit_report_area_created_id ON audit_events(area,created_at DESC,id DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_audit_report_user_created_id ON audit_events(created_by_name,created_at DESC,id DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_audit_events_area_created ON audit_events(area, created_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_audit_events_entity_created ON audit_events(entity_type, entity_id, created_at DESC)"),
  ]);
  return d1;
}

function json(value: unknown) {
  try { return JSON.stringify(value ?? {}); } catch { return "{}"; }
}

type AuditEvent = {
  area: string; action: string; entityType: string; entityId?: string; summary: string; before?: unknown; after?: unknown;
};

export function prepareAudit(d1: D1Database, user: AuthUser, event: AuditEvent) {
  return d1.prepare(`INSERT INTO audit_events (id, area, action, entity_type, entity_id, summary,
    before_data, after_data, created_by_user_id, created_by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(`AUD-${crypto.randomUUID()}`, event.area, event.action, event.entityType, event.entityId || "", event.summary,
      json(event.before), json(event.after), user.id, user.displayName);
}

export async function writeAudit(user: AuthUser, event: AuditEvent) {
  await prepareAudit(await ensureAuditSchema(),user,event).run();
}
