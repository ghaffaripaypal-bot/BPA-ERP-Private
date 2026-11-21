import { runTaskEscalations as escalate } from "../app/lib/task-store.mjs";

// Hourly host job: due/overdue reminders and the step-by-step escalation chain.
// Idempotent through task_reminders/user_notifications dedupe keys.
export async function runTaskEscalations(db: D1Database, now = new Date()) {
  return escalate(db, now);
}
