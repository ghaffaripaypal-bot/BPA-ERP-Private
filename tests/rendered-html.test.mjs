import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(new Request("http://localhost/", { headers: { accept: "text/html" } }), {
    ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
  }, { waitUntil() {}, passThroughOnException() {} });
}

test("server-renders the secure BPA ERP login", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /<title>BPA ERP \| سامانه یکپارچه کارخانه<\/title>/i);
  assert.match(html, /ورود امن کارکنان BPA/);
  assert.match(html, /نام کاربری یا ایمیل/);
  assert.match(html, /پنج تلاش ناموفق/);
  assert.doesNotMatch(html, /انتخاب کاربر|codex-preview|Your site is taking shape|react-loading-skeleton/i);
});

test("protects identity data and connects daily orders to production", async () => {
  const [page, auth, login, usersRoute, orderRoute, workflowRoute] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../db/auth.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/auth/login/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/users/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/production-orders/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/workflow-records/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(login, /identity\?: string/);
  assert.doesNotMatch(login, /userId\?: string/);
  assert.match(usersRoute, /requireSessionUser/);
  assert.match(usersRoute, /isProductionManager/);
  assert.match(auth, /PBKDF2/);
  assert.match(auth, /120_000/);
  assert.match(auth, /failed_login_count/);
  assert.match(auth, /\+15 minutes/);
  assert.match(page, /دستور تولید روزانه/);
  assert.match(page, /roleVisibleViews/);
  assert.match(orderRoute, /جمع دستورهای روزانه از تعداد برنامه ماهانه بیشتر می‌شود/);
  assert.match(workflowRoute, /productionOrderId/);
  assert.match(workflowRoute, /دستور تولید، برنامه، محصول و BOM با یکدیگر تطابق ندارند/);
});
