import { startSession } from "../../../../db/auth";
import { RUNTIME_SCHEMA_MISSING, runtimeSchemaErrorMessage } from "../../../../db/runtime-schema";
import {beginMfa,mfaCookie,mfaFailure} from '../../../../db/mfa';

export async function POST(request: Request) {
  if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403});
  try {
    const payload = await request.json() as { identity?: string; pin?: string };
    const session = await startSession(String(payload.identity ?? ""), String(payload.pin ?? ""), request);
    if (session && "locked" in session) return Response.json({ error: "حساب به‌دلیل تلاش ناموفق موقتاً قفل شده است. ۱۵ دقیقه بعد دوباره تلاش کنید." }, { status: 429 });
    if (!session) return Response.json({ error: "نام کاربری، شماره موبایل یا رمز ورود صحیح نیست." }, { status: 401 });
    if('secondFactorRequired' in session){
      const challenge=await beginMfa(session.userId,'login','',session.credentialHash);
      return Response.json({secondFactorRequired:true,method:challenge.method,message:challenge.message},{headers:{'Set-Cookie':mfaCookie(request,challenge.token),'Cache-Control':'private, no-store'}});
    }
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    return Response.json({ user: session.user }, {
      headers: { "Set-Cookie": `bpa_session=${session.id}; Path=/; HttpOnly; SameSite=Strict${secure}; Max-Age=10800` },
    });
  } catch (error) {
    const schemaMessage = runtimeSchemaErrorMessage(error, "");
    if (schemaMessage.startsWith(RUNTIME_SCHEMA_MISSING)) return Response.json({ error: schemaMessage }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
    return mfaFailure(error);
  }
}
