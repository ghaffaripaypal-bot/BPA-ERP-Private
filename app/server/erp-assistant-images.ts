import { env } from 'cloudflare:workers';
import { getRuntimeD1 } from '../../db/runtime-schema';
import { assistantImageType, type AssistantImageType } from '../lib/erp-assistant-image-type';
import { AssistantPrivateIssue, assistantUuid } from './erp-assistant-private-http';

export type { AssistantImageType };
export type AssistantImageRef = { id: string; contentType: AssistantImageType; href: string };
const maxBytes = 4 * 1024 * 1024;
const dailyQuota = 8;
const defaultUnavailable = () => new AssistantPrivateIssue('ASSISTANT_UNAVAILABLE', 503);
type ImageRow = { contentType: AssistantImageType; byteCount: number; digest: string; status: 'pending' | 'ready' };

export function assistantImageRef(id: string, contentType: AssistantImageType): AssistantImageRef {
  return { id, contentType, href: '/api/erp-assistant/image?' + new URLSearchParams({ imageId: id }) };
}

function attachments() {
  const files = (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES;
  if (!files) throw defaultUnavailable();
  return files;
}

async function hash(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function objectKey(owner: string, id: string) {
  return 'erp-assistant-images/v1/' + await hash(new TextEncoder().encode(JSON.stringify([owner, id])));
}

function rowFor(owner: string, id: string) {
  return getRuntimeD1().prepare(`SELECT content_type AS contentType,byte_count AS byteCount,digest,status
    FROM erp_assistant_images WHERE owner_user_id=? AND image_id=?`).bind(owner, id).first<ImageRow>();
}

async function readUpload(request: Request) {
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes)) throw new AssistantPrivateIssue('IMAGE_TOO_LARGE', 413);
  if (!request.body || request.headers.get('content-encoding') && request.headers.get('content-encoding') !== 'identity') {
    throw new AssistantPrivateIssue('IMAGE_FORMAT', 415);
  }
  const bytes = new Uint8Array(length === null ? maxBytes : Number(length));
  const reader = request.body.getReader();
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const next = total + value.byteLength;
      if (next > bytes.byteLength) {
        await reader.cancel().catch(() => {});
        if (next > maxBytes) throw new AssistantPrivateIssue('IMAGE_TOO_LARGE', 413);
        throw new AssistantPrivateIssue('IMAGE_FORMAT', 415);
      }
      bytes.set(value, total);
      total = next;
    }
  } finally {
    reader.releaseLock();
  }
  if (length !== null && bytes.byteLength !== total) throw new AssistantPrivateIssue('IMAGE_FORMAT', 415);
  return bytes.subarray(0, total);
}

function agrees(object: R2Object | null, row: ImageRow) {
  return Boolean(object && object.size === row.byteCount && object.customMetadata?.digest === row.digest &&
    object.httpMetadata?.contentType === row.contentType);
}

export async function uploadAssistantImage(owner: string, request: Request) {
  const id = assistantUuid(request.headers.get('idempotency-key'));
  if (!id) throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
  const claimedType = request.headers.get('content-type')?.toLowerCase();
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(claimedType ?? '')) throw new AssistantPrivateIssue('IMAGE_FORMAT', 415);
  const bytes = await readUpload(request);
  const type = assistantImageType(bytes);
  if (!type || type !== claimedType) throw new AssistantPrivateIssue('IMAGE_FORMAT', 415);
  const digest = await hash(bytes);
  const files = attachments();
  const db = getRuntimeD1();
  // Reserve the identity before object IO; a failed put can be retried with identical bytes.
  await db.prepare(`INSERT INTO erp_assistant_images(owner_user_id,image_id,content_type,byte_count,digest)
    SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM erp_assistant_images WHERE owner_user_id=? AND created_at>=date('now'))<?
    ON CONFLICT(owner_user_id,image_id) DO NOTHING`).bind(owner, id, type, bytes.byteLength, digest, owner, dailyQuota).run();
  const row = await rowFor(owner, id);
  if (!row) throw new AssistantPrivateIssue('IMAGE_QUOTA', 429);
  if (row.contentType !== type || row.byteCount !== bytes.byteLength || row.digest !== digest) throw new AssistantPrivateIssue('IMAGE_CONFLICT', 409);
  const key = await objectKey(owner, id);
  let object = await files.head(key);
  if (!object) {
    object = await files.put(key, bytes, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: type }, customMetadata: { digest } })
      ?? await files.head(key);
  }
  if (!agrees(object, row)) throw defaultUnavailable();
  await db.prepare(`UPDATE erp_assistant_images SET status='ready'
    WHERE owner_user_id=? AND image_id=? AND status='pending' AND digest=?`).bind(owner, id, digest).run();
  return assistantImageRef(id, type);
}

export async function readAssistantImage(owner: string, input: string) {
  const id = assistantUuid(input);
  if (!id) return null;
  const row = await rowFor(owner, id);
  if (!row || row.status !== 'ready') return null;
  const key = await objectKey(owner, id), files = attachments();
  const metadata = await files.head(key);
  if (!agrees(metadata, row)) throw defaultUnavailable();
  const object = await files.get(key);
  if (!object || !agrees(object, row)) throw defaultUnavailable();
  const bytes = new Uint8Array(await object.arrayBuffer());
  if (bytes.byteLength !== row.byteCount || assistantImageType(bytes) !== row.contentType || await hash(bytes) !== row.digest) {
    throw defaultUnavailable();
  }
  return { bytes, contentType: row.contentType };
}
