import { env } from "cloudflare:workers";
import { canViewPurchasing, requireSessionUser } from "../../../db/auth";
import { getD1 } from "../../../db";

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const key = new URL(request.url).searchParams.get("key") || "";
    if (!key.startsWith("attachments/") && !key.startsWith("profiles/")) return Response.json({ error: "فایل معتبر نیست." }, { status: 400 });
    const files = (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES;
    if (!files) return Response.json({ error: "فضای فایل هنوز فعال نیست." }, { status: 503 });
    const object = await files.get(key);
    if (!object) return Response.json({ error: "فایل پیدا نشد." }, { status: 404 });
    const metadata = object.customMetadata || {};
    if (key.startsWith("profiles/")) {
      // Profile photos are visible only to signed-in factory users.
    } else if (metadata.kind === "chat") {
      const member = await getD1().prepare("SELECT id FROM conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1").bind(metadata.conversationId || "", user.id).first();
      if (!member) return Response.json({ error: "به این فایل دسترسی ندارید." }, { status: 403 });
    } else if (metadata.kind === "purchase" && !canViewPurchasing(user)) {
      return Response.json({ error: "به این فایل دسترسی ندارید." }, { status: 403 });
    }
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("Cache-Control", "private, no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    if (!headers.has("Content-Disposition")) headers.set("Content-Disposition", `attachment; filename="${(metadata.originalName || "attachment").replace(/[\\\"\r\n]/g, "-")}"`);
    return new Response(object.body, { headers });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: "دریافت فایل انجام نشد." }, { status: 500 });
  }
}
