import { listUsers } from "../../../db/auth";
import { isProductionManager, requireSessionUser } from "../../../db/auth";

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!isProductionManager(user)) return Response.json({ error: "فقط مدیر تولید مجاز است." }, { status: 403 });
    return Response.json({ users: await listUsers() });
  } catch (error) {
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "خطا در دریافت کاربران" }, { status });
  }
}
