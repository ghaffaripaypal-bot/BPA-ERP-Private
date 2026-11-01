import app from "../dist/server/index.js";
import { version } from "../package.json";
import type { StagingEnv, Request, Response as WorkerResponse, ExecutionContext } from "../worker-staging-configuration";
declare const HTMLRewriter: typeof import("../worker-staging-configuration").HTMLRewriter;
declare const Response: typeof import("../worker-staging-configuration").Response;
declare const Headers: typeof import("../worker-staging-configuration").Headers;

// This entry point belongs only to wrangler.staging.jsonc. No production routes,
// scheduled tasks, relay configuration or credentials are shared with staging.
export default {
  async fetch(request: Request, env: StagingEnv, ctx: ExecutionContext) {
    if (env.BPA_ENVIRONMENT !== "staging") return new Response("Staging configuration required", { status: 503 });
    const url = new URL(request.url);
    if (url.pathname === "/api/staging-info") {
      const ready = await env.DB.prepare("SELECT id FROM factory_users WHERE id = 'STAGE-ADMIN' AND is_active = 1").first();
      return Response.json({ environment: "staging", version, databaseReady: Boolean(ready), productionData: false }, {
        status: ready ? 200 : 503,
        headers: { "X-BPA-Environment": "staging", "X-Robots-Tag": "noindex, nofollow, noarchive", "Cache-Control": "no-store" },
      });
    }
    // Operational SMS is deliberately unavailable in this separate environment.
    // Application SMS helpers also receive no provider/relay secrets or mobiles.
    let response: WorkerResponse;
    if (url.pathname.startsWith("/api/")) response = await app.fetch(request, env, ctx);
    else response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    headers.set("X-BPA-Environment", "staging");
    headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    if (!headers.get("Content-Type")?.includes("text/html")) return new Response(response.body, { status: response.status, headers });
    headers.set("Cache-Control", "no-store");
    headers.delete("Content-Length");
    return new HTMLRewriter().on("body", {
      element(element) {
        element.prepend(`<aside dir="rtl" style="position:sticky;top:0;z-index:2147483646;background:#fff2ce;color:#624513;text-align:center;padding:7px;font:13px/1.7 Vazir,Tahoma;border-bottom:1px solid #ddc587">محیط آزمایشی BPA · ثبت‌ها در دیتابیس جدا ذخیره می‌شوند · ${version}</aside>`, { html: true });
      },
    }).transform(new Response(response.body, { status: response.status, headers }));
  },
};
