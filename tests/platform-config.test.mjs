import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const productionConfig = JSON.parse(
  readFileSync(new URL("../wrangler.production.jsonc", import.meta.url), "utf8"),
);

test("production Worker preserves dashboard variables and avoids unsupported Free-plan limits", () => {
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
