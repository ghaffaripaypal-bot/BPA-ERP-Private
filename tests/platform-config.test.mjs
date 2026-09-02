import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const productionConfig = JSON.parse(readFileSync(new URL("../wrangler.production.jsonc", import.meta.url), "utf8"));
const viteConfig = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
const packageConfig = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("production shell is prerendered and served asset-first", () => {
  assert.match(viteConfig, /vinext\(\{\s*prerender:\s*\{\s*routes:\s*"\*"\s*\}\s*\}\)/);
  assert.equal(productionConfig.assets?.run_worker_first, false);
  assert.match(packageConfig.scripts.build, /sync-prerendered-shell\.mjs/);
  assert.equal(existsSync(new URL("../scripts/sync-prerendered-shell.mjs", import.meta.url)), true);
});
