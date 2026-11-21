import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('GitHub checks never invoke the production publisher', () => {
  const dir = new URL('../.github/workflows/', import.meta.url);
  const files = readdirSync(dir).filter(file => /\.ya?ml$/i.test(file));
  assert.ok(files.includes('ci.yml'));
  for (const file of files) {
    const source = readFileSync(new URL(file, dir), 'utf8');
    assert.doesNotMatch(source, /publish-liara-release|LIARA_API_TOKEN|BPA_LIARA_PRODUCTION_ACCEPTED/);
  }
});
