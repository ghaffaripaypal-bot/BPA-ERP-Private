import { listUsers } from "../../../db/auth";

export async function GET() {
  try {
    return Response.json({ users: await listUsers() });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "خطا در دریافت کاربران" }, { status: 500 });
  }
}
