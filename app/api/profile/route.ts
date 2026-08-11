import { createApiToken, getSessionUser, isProductionManager, listApiTokens, revokeApiToken, updateUserProfile } from "../../../db/auth";

function unauthorized() { return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 }); }

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorized();
  return Response.json({ user, apiTokens: isProductionManager(user) ? await listApiTokens(user) : [] });
}

export async function PATCH(request: Request) {
  try {
    const user = await getSessionUser(request);
    if (!user) return unauthorized();
    const payload = await request.json() as { email?: string; mobile?: string; currentPin?: string; newPin?: string };
    const updatedUser = await updateUserProfile(user, payload);
    return Response.json({ user: updatedUser });
  } catch (error) {
    const message = error instanceof Error ? error.message : "PROFILE_UPDATE_FAILED";
    const errors: Record<string, string> = { EMAIL_INVALID: "ایمیل معتبر نیست.", MOBILE_INVALID: "شماره موبایل معتبر نیست.", PIN_SHORT: "PIN جدید حداقل ۶ کاراکتر باشد.", PIN_CURRENT_INVALID: "PIN فعلی صحیح نیست." };
    return Response.json({ error: errors[message] ?? "ذخیره تغییرات انجام نشد." }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getSessionUser(request);
    if (!user) return unauthorized();
    if (!isProductionManager(user)) return Response.json({ error: "مدیریت API فقط برای مدیر تولید فعال است." }, { status: 403 });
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
