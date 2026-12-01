import { env } from "cloudflare:workers";

type FileContext = { kind: "chat" | "purchase"; ownerUserId: string; conversationId?: string; requestId?: string };

function decodeDataUrl(value: string) {
  const comma = value.indexOf(",");
  if (comma < 0) throw new Error("FILE_DATA_INVALID");
  const header = value.slice(0, comma);
  const contentType = header.match(/^data:([^;,]+)/i)?.[1] || "application/octet-stream";
  const binary = atob(value.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return { bytes, contentType };
}

function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) || "attachment";
}

export async function storePrivateAttachment(context: FileContext, name: string, declaredType: string, dataUrl: string) {
  const files = (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES;
  if (!files) return dataUrl;
  if (dataUrl.startsWith("r2:")) {
    const key = dataUrl.slice(3);
    if (!key.startsWith(`attachments/${context.kind}/`)) throw new Error("FILE_REFERENCE_INVALID");
    const object = await files.head(key);
    const metadata = object?.customMetadata || {};
    if (!object || metadata.kind !== context.kind || metadata.ownerUserId !== context.ownerUserId) throw new Error("FILE_REFERENCE_FORBIDDEN");
    if (context.kind === "purchase" && metadata.requestId && metadata.requestId !== context.requestId) throw new Error("FILE_REFERENCE_FORBIDDEN");
    if (context.kind === "chat" && metadata.conversationId !== context.conversationId) throw new Error("FILE_REFERENCE_FORBIDDEN");
    return dataUrl;
  }
  const { bytes, contentType } = decodeDataUrl(dataUrl);
  const key = `attachments/${context.kind}/${new Date().getFullYear()}/${crypto.randomUUID()}-${safeName(name)}`;
  await files.put(key, bytes, {
    httpMetadata: { contentType: declaredType || contentType, contentDisposition: `attachment; filename="${safeName(name)}"` },
    customMetadata: { kind: context.kind, ownerUserId: context.ownerUserId, conversationId: context.conversationId || "", requestId: context.requestId || "", originalName: name.slice(0, 180) },
  });
  return `r2:${key}`;
}
