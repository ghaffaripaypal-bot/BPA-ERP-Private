import { startSession } from "../../../../db/auth";

export async function POST(request: Request) {
  try {
    const payload = await request.json() as { userId?: string; pin?: string };
    const session = await startSession(String(payload.userId ?? ""), String(payload.pin ?? ""));
    if (!session) return Response.json({ error: "کاربر یا PIN صحیح نیست." }, { status: 401 });
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    return Response.json({ user: session.user }, {
      headers: { "Set-Cookie": `bpa_session=${session.id}; Path=/; HttpOnly; SameSite=Strict${secure}; Max-Age=43200` },
    });
  } catch {
    return Response.json({ error: "ورود انجام نشد. دوباره تلاش کنید." }, { status: 400 });
  }
}
