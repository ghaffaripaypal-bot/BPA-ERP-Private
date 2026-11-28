import { env } from "cloudflare:workers";

const WINDOW_MS = 60_000;
const LIMIT = 60;

export function apiStorage(): R2Bucket {
  const storage = (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES;
  if (!storage) throw new Error("API_STORAGE_UNAVAILABLE");
  return storage;
}

/**
 * Sixty shared, conditional leases implement a rolling minute without DB writes.
 * Each slot is reused at most once/minute, avoiding R2's 1 write/sec/object limit.
 * No process-local counter, schema bootstrap, or database audit is involved.
 */
export async function takeApiLease(storage: R2Bucket, tokenId: string, now = Date.now()) {
  return takeConditionalLease(storage, `api-v1/rate/${encodeURIComponent(tokenId)}/`,
    { limit: LIMIT, windowMs: WINDOW_MS, now });
}

export async function takeConditionalLease(storage: R2Bucket, prefix: string, {
  limit, windowMs, now = Date.now(),
}: { limit: number; windowMs: number; now?: number }) {
  if (!Number.isInteger(limit) || limit < 1 || limit > LIMIT
    || !Number.isInteger(windowMs) || windowMs <= 0 || windowMs > 86_400_000) {
    throw new Error("API_RATE_STATE_INVALID");
  }
  const start = crypto.getRandomValues(new Uint32Array(1))[0] % limit;
  async function readSlots() {
    const snapshot = await storage.list({ prefix, limit: 100, include: ["customMetadata"] });
    if (snapshot.truncated) throw new Error("API_RATE_STATE_INVALID");
    const slots = new Map<string, R2Object>();
    let awaitingFormerSlots = 0;
    for (const object of snapshot.objects) {
      const slot = object.key.slice(prefix.length);
      const index = Number(slot.slice(0, -5));
      const usedAt = Number(object.customMetadata?.usedAt);
      if (!object.key.startsWith(prefix) || !/^(?:0|[1-9][0-9]?)\.json$/.test(slot)
        || index >= LIMIT || slots.has(object.key) || !Number.isFinite(usedAt)) {
        throw new Error("API_RATE_STATE_INVALID");
      }
      slots.set(object.key, object);
      // After a lower configured cap, previously issued leases keep their window.
      if (index >= limit) awaitingFormerSlots = Math.max(awaitingFormerSlots, usedAt + windowMs - now);
    }
    return { slots, awaitingFormerSlots: Math.ceil(awaitingFormerSlots / 1000) };
  }
  let { slots, awaitingFormerSlots } = await readSlots();
  if (awaitingFormerSlots) return { allowed: false, retryAfter: awaitingFormerSlots };
  // Only the standalone filesystem host opts into scanning all sixty slots.
  // R2 retains the Workers budget; arbitrary capability values cannot raise it.
  const attemptLimit = (storage as R2Bucket & { readonly rateLeaseAttemptLimit?: number }).rateLeaseAttemptLimit === 60 ? 60 : 40;
  const retryWindow = Math.ceil(windowMs / 1000);
  let retryAfter = retryWindow;
  let attempts = 0;
  for (let offset = 0; offset < limit; offset++) {
    const key = `${prefix}${(start + offset) % limit}.json`;
    const current = slots.get(key);
    if (current) {
      const usedAt = Number(current.customMetadata?.usedAt);
      if (!Number.isFinite(usedAt)) throw new Error("API_RATE_STATE_INVALID");
      const remaining = usedAt + windowMs - now;
      if (remaining > 0) { retryAfter = Math.min(retryAfter, Math.max(1, Math.ceil(remaining / 1000))); continue; }
    }
    // Leave room for authentication, role checks, data and audit subrequests.
    if (++attempts > attemptLimit) throw new Error("API_RATE_CONTENTION");
    try {
      const saved = await storage.put(key, JSON.stringify({ usedAt: now, lease: crypto.randomUUID() }), {
        onlyIf: current ? { etagMatches: current.etag } : { etagDoesNotMatch: "*" },
        customMetadata: { usedAt: String(now) },
        httpMetadata: { contentType: "application/json" },
      });
      if (saved) return { allowed: true, retryAfter: 0 };
    } catch (error) {
      // R2 may rate-limit a contended object before evaluating its condition.
      const failure = error as { code?: number; status?: number; message?: string };
      const isSlotContention = failure?.code === 10058 || failure?.status === 429 ||
        (typeof failure?.message === "string" && /\(10058\)$/.test(failure.message));
      if (!isSlotContention) throw error;
    }
    // Contention invalidates our list snapshot. Bounded refreshes avoid
    // spending the mutation budget retrying slots another request just filled.
    // A refreshed full window yields 429; free slots after the attempt budget
    // fail closed instead of certifying an unobserved exhausted window.
    if (attempts % 20 === 0) {
      ({ slots, awaitingFormerSlots } = await readSlots());
      if (awaitingFormerSlots) return { allowed: false, retryAfter: awaitingFormerSlots };
      retryAfter = retryWindow;
      offset = -1;
    }
  }
  return { allowed: false, retryAfter };
}

export type ApiRequestEvent = {
  requestId: string; at: string; tokenId: string | null; method: string;
  route: string; scope: string | null; status: number; durationMs: number;
};

export async function recordApiRequest(event: ApiRequestEvent) {
  try {
    await apiStorage().put(`api-v1/audit/${event.at.slice(0, 10)}/${event.requestId}.json`, JSON.stringify(event), {
      httpMetadata: { contentType: "application/json" },
    });
  } catch {
    // Logs remain available to the runtime log collector even if R2 is down.
    console.info("API_V1_REQUEST", JSON.stringify({ ...event, status: 503, auditStorage: "unavailable" }));
    throw new Error("API_AUDIT_UNAVAILABLE");
  }
  console.info("API_V1_REQUEST", JSON.stringify(event));
}
