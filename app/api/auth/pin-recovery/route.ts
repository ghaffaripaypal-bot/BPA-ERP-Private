import { handlePinRecoveryRequest, isProductionManager, listPinRecoveryRequests, requestPinRecovery, requireSessionUser } from "../../../../db/auth";

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!isProductionManager(user)) return Response.json({ error: "فقط مدیر تولید مجاز است." }, { status: 403 });
    return Response.json({ requests: await listPinRecoveryRequests(user) });
  } catch {
    return Response.json({ error: "دریافت درخواست‌های بازیابی انجام نشد." }, { status: 401 });
  }
}

export async function POST(request: Request) {
  const payload = await request.json() as Record<string, unknown>;
  if (String(payload.action || "request") === "request") {
    await requestPinRecovery(String(payload.identity || ""), String(payload.contact || ""));
    return Response.json({ accepted: true, message: "اگر اطلاعات با حساب شما منطبق باشد، درخواست بازیابی برای مدیر سامانه ثبت شد." });
  }
  try {
    const user = await requireSessionUser(request);
    if (!isProductionManager(user)) return Response.json({ error: "فقط مدیر تولید مجاز است." }, { status: 403 });
    const action = String(payload.action || "");
    if (action !== "approve" && action !== "reject") return Response.json({ error: "عملیات معتبر نیست." }, { status: 400 });
    return Response.json(await handlePinRecoveryRequest(user, String(payload.id || ""), action));
  } catch (error) {
    const message = error instanceof Error && error.message === "RECOVERY_REQUEST_INVALID" ? "این درخواست قبلاً تعیین تکلیف شده یا معتبر نیست." : "انجام عملیات بازیابی ممکن نشد.";
    return Response.json({ error: message }, { status: 400 });
  }
}
