import { evaluateNewPassword } from "../../lib/password-policy.mjs";
import { env } from "cloudflare:workers";
import { getD1 } from "../../../db";
import { createApiToken, getSessionUser, listApiTokens, revokeApiToken, updateUserProfile, newPasswordPolicyForUser, passwordPolicyErrorPayload } from "../../../db/auth";

function unauthorized() { return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 }); }

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorized();
  const authority = await newPasswordPolicyForUser(user);
  return Response.json({ user, passwordPolicy: { minLength: evaluateNewPassword("", { authority }).minLength }, apiTokens: !user.mustChangePin && user.id === "usr-milad-zamani" ? await listApiTokens(user) : [] }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request) {
  try {
    const user = await getSessionUser(request);
    if (!user) return unauthorized();
    const payload = await request.json() as { username?: string; email?: string; mobile?: string; currentPin?: string; newPin?: string; avatarData?: string };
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
    const policy = passwordPolicyErrorPayload(error);
    if (policy) return Response.json({ error: `رمز جدید باید حداقل ${policy.minLength} نویسه باشد و شرایط رمز امن را داشته باشد.`, ...policy }, { status: 400 });
    const message = error instanceof Error ? error.message : "PROFILE_UPDATE_FAILED";
    const errors: Record<string, string> = { USERNAME_INVALID: "نام کاربری باید ۳ تا ۳۲ کاراکتر انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.", USERNAME_TAKEN: "این نام کاربری قبلاً استفاده شده است.", EMAIL_TAKEN: "این ایمیل قبلاً استفاده شده است.", MOBILE_TAKEN: "این شماره موبایل برای حساب دیگری ثبت شده است.", EMAIL_INVALID: "ایمیل معتبر نیست.", MOBILE_INVALID: "شماره موبایل معتبر نیست.", PIN_SHORT: "رمز ورود جدید حداقل ۶ کاراکتر باشد.", PIN_CURRENT_INVALID: "رمز ورود فعلی صحیح نیست.", AVATAR_INVALID: "فرمت عکس پروفایل معتبر نیست.", AVATAR_TOO_LARGE: "حجم عکس پروفایل حداکثر ۲ مگابایت است.", AVATAR_STORAGE_UNAVAILABLE: "فضای فایل برای عکس پروفایل فعال نیست." };
    return Response.json({ error: errors[message] ?? "ذخیره تغییرات انجام نشد." }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getSessionUser(request);
    if (!user) return unauthorized();
    if (user.mustChangePin) return Response.json({ code: "PIN_CHANGE_REQUIRED", error: "ابتدا رمز شخصی امن را در پروفایل ثبت کنید." }, { status: 403 });
    if (user.id !== "usr-milad-zamani") return Response.json({ error: "مدیریت API فقط برای مدیر فعال است." }, { status: 403 });
    const payload = await request.json() as { action?: string; label?: string; id?: string };
    if (payload.action === "revoke-token") {
      await revokeApiToken(user, String(payload.id ?? ""));
      return Response.json({ revoked: true });
    }
    const apiToken = await createApiToken(user, String(payload.label ?? ""));
    return Response.json({ apiToken }, { status: 201 });
  } catch {
    return Response.json({ error: "ساخت کلید API انجام نشد." }, { status: 400 });
  }
}
