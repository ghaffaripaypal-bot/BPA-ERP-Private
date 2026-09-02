import { startSession } from "../../../../db/auth";
import { RUNTIME_SCHEMA_MISSING, runtimeSchemaErrorMessage } from "../../../../db/runtime-schema";

export async function POST(request: Request) {
  try {
    const payload = await request.json() as { identity?: string; pin?: string };
    const session = await startSession(String(payload.identity ?? ""), String(payload.pin ?? ""));
    if (session && "locked" in session) return Response.json({ error: "حساب به‌دلیل تلاش ناموفق موقتاً قفل شده است. ۱۵ دقیقه بعد دوباره تلاش کنید." }, { status: 429 });
    if (!session) return Response.json({ error: "نام کاربری یا رمز ورود صحیح نیست." }, { status: 401 });
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    return Response.json({ user: session.user }, {
      headers: { "Set-Cookie": `bpa_session=${session.id}; Path=/; HttpOnly; SameSite=Strict${secure}; Max-Age=43200` },
    });
  } catch (error) {
    console.error("AUTH_LOGIN_FAILED", error);
    const schemaMessage = runtimeSchemaErrorMessage(error, "");
    if (schemaMessage.startsWith(RUNTIME_SCHEMA_MISSING))
      return Response.json({ error: schemaMessage }, { status: 503 });
    return Response.json({ error: "ورود انجام نشد. دوباره تلاش کنید." }, { status: 400 });
  }
}
