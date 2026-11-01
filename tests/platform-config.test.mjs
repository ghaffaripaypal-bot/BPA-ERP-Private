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

// Preserve master-only regression cases during release integration.
{
const { default: assert } = await import("node:assert/strict");
const { existsSync, readFileSync } = await import("node:fs");
const { fileURLToPath } = await import("node:url");
const { default: test } = await import("node:test");
const { ESLint } = await import("eslint");
const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const productionConfig = JSON.parse(
  readFileSync(new URL("../wrangler.production.jsonc", import.meta.url), "utf8"),
);
const viteConfig = readFileSync(
  new URL("../vite.config.ts", import.meta.url),
  "utf8",
);
test("production pages are pre-rendered and served asset-first", () => {
  assert.match(viteConfig, /vinext\(\{\s*prerender:\s*\{\s*routes:\s*"\*"\s*\}\s*\}\)/);
  assert.equal(productionConfig.assets?.run_worker_first, false);
  assert.equal(
    existsSync(new URL("../dist/client/index.html", import.meta.url)),
    true,
  );
});

test("production Worker preserves variables without an unconfirmed paid-plan CPU override", () => {
  assert.equal(productionConfig.keep_vars, true);
  assert.equal("limits" in productionConfig, false);
});

test("production Worker persists invocation logs and sampled traces", () => {
  assert.equal(productionConfig.observability?.enabled, true);
  assert.equal(productionConfig.observability?.logs?.enabled, true);
  assert.equal(productionConfig.observability?.logs?.head_sampling_rate, 1);
  assert.equal(productionConfig.observability?.logs?.invocation_logs, true);
  assert.equal(productionConfig.observability?.logs?.persist, true);
  assert.equal(productionConfig.observability?.traces?.enabled, true);
  assert.equal(productionConfig.observability?.traces?.head_sampling_rate, 0.01);
  assert.equal(productionConfig.observability?.traces?.persist, true);
});

test("ESLint ignores only root site-package artifacts, not application source", async () => {
  const eslint = new ESLint({ cwd: repositoryRoot });

  assert.equal(
    await eslint.isPathIgnored(
      ".site-package-sample/dist/server/ssr/index.js",
    ),
    true,
  );
  assert.equal(await eslint.isPathIgnored("app/page.tsx"), false);
});
}
