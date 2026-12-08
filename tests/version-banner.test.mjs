import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const pageUrl = new URL("../app/page.tsx", import.meta.url);
const packageUrl = new URL("../package.json", import.meta.url);

test("keeps the visible version banner equal to the package version", async () => {
  const [page, packageJson] = await Promise.all([readFile(pageUrl, "utf8"), readFile(packageUrl, "utf8")]);
  const declarations = [...page.matchAll(/const APP_VERSION = "([^"]+)"/g)];
  assert.equal(declarations.length, 1, "app/page.tsx باید دقیقاً یک APP_VERSION اعلام کند.");
  const appVersion = declarations[0][1];
  const packageVersion = JSON.parse(packageJson).version;
  // 0.90.30 shipped with package.json at 0.90.30 and this banner still at 0.90.29,
  // so the live page and the native update check disagreed with the server version.
  assert.equal(appVersion, packageVersion, `نسخهٔ بنر (${appVersion}) با package.json (${packageVersion}) یکی نیست.`);
  assert.match(appVersion, /^\d+\.\d+\.\d+(?:-rc\.\d+)?$/);
  assert.match(page, /BPA ERP · v\{APP_VERSION\}/);
  assert.match(page, /<NativeClientUpdate version=\{APP_VERSION\} \/>/);
  assert.ok([...page.matchAll(/\{APP_VERSION\}/g)].length >= 3, "بنر ورود، بنر کنار و بررسی نسخهٔ نیتیو همه از همین ثابت بخوانند.");
});
