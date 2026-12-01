import { env } from 'cloudflare:workers';
import { getRuntimeD1 } from '../../db/runtime-schema';
import { assistantAttachmentLimit, assistantAttachmentMime, isAssistantImageMime, type AssistantAttachmentMime } from '../lib/erp-assistant-attachment';
import { assistantImageType } from '../lib/erp-assistant-image-type';
import type { AssistantImageRef } from '../lib/erp-assistant-protocol';
import { AssistantPrivateIssue, assistantUuid } from './erp-assistant-private-http';

const dailyQuota = 8;
const defaultUnavailable = () => new AssistantPrivateIssue('ASSISTANT_UNAVAILABLE', 503);
const invalidFormat = () => new AssistantPrivateIssue('IMAGE_FORMAT', 415);
type AttachmentRow = { contentType: AssistantAttachmentMime; byteCount: number; digest: string; status: 'pending' | 'ready'; filename: string | null };

export function assistantImageRef(id: string, contentType: AssistantAttachmentMime, filename?: string | null): AssistantImageRef {
  return { id, contentType, href: '/api/erp-assistant/image?' + new URLSearchParams({ imageId: id }), ...(filename && { filename }) };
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

async function objectKey(owner: string, id: string, image: boolean) {
  const prefix = image ? 'erp-assistant-images/v1/' : 'erp-assistant-documents/v1/';
  return prefix + await hash(new TextEncoder().encode(JSON.stringify([owner, id])));
}

function rowFor(owner: string, id: string) {
  return getRuntimeD1().prepare(`SELECT content_type AS contentType,byte_count AS byteCount,digest,status,NULL AS filename
    FROM erp_assistant_images WHERE owner_user_id=? AND image_id=?
    UNION ALL SELECT content_type,byte_count,digest,status,filename
    FROM erp_assistant_documents WHERE owner_user_id=? AND document_id=?`).bind(owner, id, owner, id).first<AttachmentRow>();
}

async function readUpload(request: Request) {
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > assistantAttachmentLimit)) {
    throw new AssistantPrivateIssue('IMAGE_TOO_LARGE', 413);
  }
  const encoding = request.headers.get('content-encoding');
  if (!request.body || encoding && encoding !== 'identity') throw invalidFormat();
  const bytes = new Uint8Array(length === null ? assistantAttachmentLimit : Number(length));
  const reader = request.body.getReader();
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const next = total + value.byteLength;
      if (next > bytes.byteLength) {
        await reader.cancel().catch(() => {});
        if (next > assistantAttachmentLimit) throw new AssistantPrivateIssue('IMAGE_TOO_LARGE', 413);
        throw invalidFormat();
      }
      bytes.set(value, total);
      total = next;
    }
  } finally {
    reader.releaseLock();
  }
  if (length !== null && bytes.byteLength !== total) throw invalidFormat();
  return bytes.subarray(0, total);
}

function containsC0Control(value: string, allowTextWhitespace = false) {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 32 && !(allowTextWhitespace && code >= 9 && code <= 13)) return true;
  }
  return false;
}

function documentFilename(value: string | null) {
  try {
    if (!value || value.length > 2160) throw invalidFormat();
    const filename = decodeURIComponent(value).normalize('NFC').trim();
    if (!filename || filename.length > 180 || containsC0Control(filename) || /^[. ]|[. ]$|[\x7f/\\<>:"|?*\u202a-\u202e\u2066-\u2069]/u.test(filename)) throw invalidFormat();
    return filename;
  } catch {
    throw invalidFormat();
  }
}

function documentBytesMatch(bytes: Uint8Array, type: string, filename: string) {
  if (!bytes.byteLength || assistantAttachmentMime(filename) !== type) return false;
  const prefix = String.fromCharCode(...bytes.subarray(0, 8));
  if (type === 'application/pdf') return /^%PDF-[12]\.\d/.test(prefix);
  if (type === 'application/rtf') return prefix.startsWith('{\\rtf');
  if (type.startsWith('application/vnd.openxmlformats-') || type === 'application/vnd.oasis.opendocument.text') {
    return prefix.startsWith('PK\x03\x04');
  }
  if (['application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint'].includes(type)) {
    return prefix === '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1';
  }
  try {
    const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    return !containsC0Control(text, true);
  } catch {
    return false;
  }
}

function agrees(object: R2Object | null, row: AttachmentRow) {
  return Boolean(object && object.size === row.byteCount && object.customMetadata?.digest === row.digest &&
    object.httpMetadata?.contentType === row.contentType && (object.customMetadata?.filename ?? null) === row.filename);
}

export async function uploadAssistantImage(owner: string, request: Request) {
  const id = assistantUuid(request.headers.get('idempotency-key'));
  if (!id) throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
  const claimedType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() ?? '';
  const image = isAssistantImageMime(claimedType);
  const filename = image ? null : documentFilename(request.headers.get('x-bpa-assistant-filename'));
  const type = filename === null ? (image ? claimedType : null) : assistantAttachmentMime(filename);
  if (!type || type !== claimedType) throw invalidFormat();
  const bytes = await readUpload(request);
  if (filename === null ? assistantImageType(bytes) !== type : !documentBytesMatch(bytes, type, filename)) throw invalidFormat();
  const digest = await hash(bytes);
  const files = attachments();
  const db = getRuntimeD1();
  const table = image ? 'erp_assistant_images' : 'erp_assistant_documents';
  const idColumn = image ? 'image_id' : 'document_id';
  const otherTable = image ? 'erp_assistant_documents' : 'erp_assistant_images';
  const otherId = image ? 'document_id' : 'image_id';
  // Both formats share the same identity and quota. Reserve before immutable object IO.
  await db.prepare(`INSERT INTO ${table}(owner_user_id,${idColumn},content_type,byte_count,digest${image ? '' : ',filename'})
    SELECT ?,?,?,?,?${image ? '' : ',?'} WHERE NOT EXISTS (
      SELECT 1 FROM ${otherTable} WHERE owner_user_id=? AND ${otherId}=?
    ) AND ((SELECT COUNT(*) FROM erp_assistant_images WHERE owner_user_id=? AND created_at>=date('now'))+
      (SELECT COUNT(*) FROM erp_assistant_documents WHERE owner_user_id=? AND created_at>=date('now')))<?
    ON CONFLICT(owner_user_id,${idColumn}) DO NOTHING`)
    .bind(owner, id, type, bytes.byteLength, digest, ...(filename === null ? [] : [filename]), owner, id, owner, owner, dailyQuota).run();
  const row = await rowFor(owner, id);
  if (!row) throw new AssistantPrivateIssue('IMAGE_QUOTA', 429);
  if (row.contentType !== type || row.byteCount !== bytes.byteLength || row.digest !== digest || row.filename !== filename) {
    throw new AssistantPrivateIssue('IMAGE_CONFLICT', 409);
  }
  const key = await objectKey(owner, id, image);
  let object = await files.head(key);
  if (!object) {
    object = await files.put(key, bytes, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: type },
      customMetadata: { digest, ...(filename && { filename }) } }) ?? await files.head(key);
  }
  if (!agrees(object, row)) throw defaultUnavailable();
  await db.prepare(`UPDATE ${table} SET status='ready'
    WHERE owner_user_id=? AND ${idColumn}=? AND status='pending' AND digest=?`).bind(owner, id, digest).run();
  return assistantImageRef(id, type, filename);
}

export async function readAssistantImage(owner: string, input: string) {
  const id = assistantUuid(input);
  if (!id) return null;
  const row = await rowFor(owner, id);
  if (!row || row.status !== 'ready') return null;
  const object = await attachments().get(await objectKey(owner, id, row.filename === null));
  if (!object || !agrees(object, row)) throw defaultUnavailable();
  const bytes = new Uint8Array(await object.arrayBuffer());
  const exactType = row.filename === null ? assistantImageType(bytes) === row.contentType
    : documentBytesMatch(bytes, row.contentType, row.filename);
  if (bytes.byteLength !== row.byteCount || !exactType || await hash(bytes) !== row.digest) throw defaultUnavailable();
  return { bytes, contentType: row.contentType, ...(row.filename && { filename: row.filename }) };
}
