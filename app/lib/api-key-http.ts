export function apiKeyJson(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie", "X-Content-Type-Options": "nosniff" } });
}

export function apiKeyMutationGuard(request: Request) {
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") return apiKeyJson({ error: "FORBIDDEN" }, 403);
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return apiKeyJson({ error: "JSON_REQUIRED" }, 415);
  return null;
}

export function apiKeyError(error: unknown) {
  const code = error && typeof error === "object" && "message" in error ? String(error.message) : "";
  if (code === "ROLE_PERMISSION_DENIED" || code === "FORBIDDEN") return apiKeyJson({ error: code }, 403);
  if (code === "API_KEY_NOT_FOUND") return apiKeyJson({ error: code }, 404);
  if (code === "API_KEY_REVOKED" || code === "API_KEY_CONFLICT") return apiKeyJson({ error: code }, 409);
  if (["API_DRAFT_INVALID", "API_LABEL_INVALID", "API_SCOPE_INVALID", "API_EXPIRY_INVALID", "API_ID_INVALID", "API_ACTION_INVALID"].includes(code)) return apiKeyJson({ error: code }, 400);
  return apiKeyJson({ error: "SERVICE_UNAVAILABLE" }, 503);
}
