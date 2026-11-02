import { getSessionUser } from "../../../../db/auth";
import { createManagedApiKey, listManagedApiKeys, revokeManagedApiKey, updateManagedApiKey } from "../../../../db/api-key-admin";
import { apiKeyJson as json, apiKeyMutationGuard, apiKeyError } from "../../../lib/api-key-http";

export const dynamic = "force-dynamic";
async function handle(request: Request) {
  try {
    const user = await getSessionUser(request);
    if (!user) return json({ error: "AUTH_REQUIRED" }, 401);
    if (user.id !== "usr-milad-zamani") return json({ error: "FORBIDDEN" }, 403);
    if (new URL(request.url).search) return json({ error: "INVALID_QUERY" }, 400);
    if (request.method === "GET") return json({ keys: await listManagedApiKeys(user) });
    const blocked = apiKeyMutationGuard(request); if (blocked) return blocked;
    let input: unknown;
    try { input = await request.json(); } catch { return json({ error: "API_DRAFT_INVALID" }, 400); }
    if (!input || typeof input !== "object" || Array.isArray(input)) return json({ error: "API_DRAFT_INVALID" }, 400);
    if (request.method === "POST") return json(await createManagedApiKey(user, input), 201);
    if (request.method === "PATCH") return json({ apiKey: await updateManagedApiKey(user, input as Record<string, unknown>) });
    if (request.method === "DELETE") return json({ apiKey: await revokeManagedApiKey(user, (input as Record<string, unknown>).id) });
    return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  } catch (error) {
    return apiKeyError(error);
  }
}
export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const DELETE = handle;
