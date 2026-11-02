import { env } from "cloudflare:workers";
import { getD1 } from "../../../db";
import { getSessionUser, listApiTokens, updateUserProfile } from "../../../db/auth";
import { createManagedApiKey, revokeManagedApiKey } from "../../../db/api-key-admin";
import { apiKeyJson, apiKeyMutationGuard, apiKeyError } from "../../lib/api-key-http";

function unauthorized() { return apiKeyJson({ error: "ابتدا وارد سامانه شوید." }, 401); }

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorized();
  return apiKeyJson({ user, apiTokens: user.id === "usr-milad-zamani" ? await listApiTokens(user) : [] });
}

export async function PATCH(request: Request) {
  try {
    const user = await getSessionUser(request);
    if (!user) return unauthorized();
    const payload = await request.json() as { email?: string; mobile?: string; currentPin?: string; newPin?: string; avatarData?: string };
    let updatedUser = await updateUserProfile(user, payload);
    if (payload.avatarData) {
      const match = payload.avatarData.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!match) throw new Error("AVATAR_INVALID");
      const binary = Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0));
      if (binary.byteLength > 2 * 1024 * 1024) throw new Error("AVATAR_TOO_LARGE");
      const files = (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES;
      if (!files) throw new Error("AVATAR_STORAGE_UNAVAILABLE");
      const extension = match[1] === "image/jpeg" ? "jpg" : match[1].split("/")[1];
      const key = `profiles/${user.id}/avatar-${crypto.randomUUID()}.${extension}`;
      await files.put(key, binary, { httpMetadata: { contentType: match[1] }, customMetadata: { kind: "profile", ownerUserId: user.id } });
      await getD1().prepare("UPDATE factory_users SET avatar_key = ? WHERE id = ?").bind(key, user.id).run();
      updatedUser = (await getSessionUser(request)) || updatedUser;
    }
    return Response.json({ user: updatedUser });
  } catch (error) {
    const message = error instanceof Error ? error.message : "PROFILE_UPDATE_FAILED";
    const errors: Record<string, string> = { EMAIL_INVALID: "ایمیل معتبر نیست.", MOBILE_INVALID: "شماره موبایل معتبر نیست.", PIN_SHORT: "رمز ورود جدید حداقل ۶ کاراکتر باشد.", PIN_CURRENT_INVALID: "رمز ورود فعلی صحیح نیست.", AVATAR_INVALID: "فرمت عکس پروفایل معتبر نیست.", AVATAR_TOO_LARGE: "حجم عکس پروفایل حداکثر ۲ مگابایت است.", AVATAR_STORAGE_UNAVAILABLE: "فضای فایل برای عکس پروفایل فعال نیست." };
    return Response.json({ error: errors[message] ?? "ذخیره تغییرات انجام نشد." }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getSessionUser(request);
    if (!user) return unauthorized();
    if (user.id !== "usr-milad-zamani") return apiKeyJson({ error: "FORBIDDEN" }, 403);
    const blocked = apiKeyMutationGuard(request); if (blocked) return blocked;
    let payload: Record<string, unknown>;
    try { const input: unknown = await request.json(); if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error(); payload = input as Record<string, unknown>; }
    catch { return apiKeyJson({ error: "API_DRAFT_INVALID" }, 400); }
    if (payload.action === "revoke-token") {
      await revokeManagedApiKey(user, payload.id);
      return apiKeyJson({ revoked: true });
    }
    if (payload.action !== "create-token") throw new Error("API_ACTION_INVALID");
    const created = await createManagedApiKey(user, { ...payload, label: payload.label ?? "اتصال خارجی", expiresAt: payload.expiresAt ?? new Date(Date.now() + 90 * 86400_000).toISOString() });
    return apiKeyJson({ apiToken: { ...created.apiKey, token: created.token } }, 201);
  } catch (error) {
    return apiKeyError(error);
  }
}
