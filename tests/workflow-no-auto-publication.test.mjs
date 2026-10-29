import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('GitHub checks never invoke the production publisher', () => {
  const workflow = readFileSync(new URL('../.github/workflows/liara.yml', import.meta.url), 'utf8');
  assert.match(workflow, /branches: \[codex\/production-warehouse-20261027\]/);
  assert.doesNotMatch(workflow, /publish-liara-release|LIARA_API_TOKEN|BPA_LIARA_PRODUCTION_ACCEPTED/);
});
