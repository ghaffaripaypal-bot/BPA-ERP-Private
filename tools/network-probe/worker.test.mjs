import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import worker, { ASSETS } from './worker.mjs';

const endpoint = 'https://erp.evotecmed.com/connection-probe';

test('retired preview redirects to normal ERP and its authenticated gateway no longer forwards requests',async()=>{
 const r=await worker.fetch(new Request(endpoint+'/erp?view=purchase'));
 assert.equal(r.status,302);assert.equal(r.headers.get('location'),'https://erp.evotecmed.com/?view=purchase');
 for(const method of ['GET','POST','PATCH'])assert.equal((await worker.fetch(new Request(endpoint+'/erp-api/auth/login',{method}))).status,410);
});

test('diagnostic response has an exact script hash and does not permit embedding or forms', async () => {
  const response = await worker.fetch(new Request(endpoint));
  const html = await response.text();
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  new Function(script);
  const csp = response.headers.get('content-security-policy');
  assert.ok(csp.includes(`script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'`));
  assert.ok(csp.includes("connect-src 'self'"));
  assert.ok(csp.includes("form-action 'none'"));
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.equal(response.headers.get('cache-control'), 'no-store, no-transform');
  assert.equal(response.headers.get('alt-svc'), null);
});

test('operational paths and write methods are not handled', async () => {
  for (const path of ['/api/auth/me', '/api/workflow-records', '/connection-probe-extra']) {
    assert.equal((await worker.fetch(new Request(new URL(path, endpoint)))).status, 404);
  }
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    assert.equal((await worker.fetch(new Request(endpoint, { method }))).status, 405);
  }
  assert.equal(await (await worker.fetch(new Request(endpoint, { method: 'HEAD' }))).text(), '');
});

test('probe has exactly eight existing public release assets', () => {
  assert.equal(ASSETS.length, 8);
  assert.equal(new Set(ASSETS).size, 8);
  for (const path of ASSETS) {
    assert.ok(path.startsWith('/_next/static/'));
    assert.ok(existsSync(new URL('../../dist/client' + path, import.meta.url)), path);
  }
});

test('deployment has only the diagnostic route and no data or service bindings', () => {
  const config = JSON.parse(readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8'));
  assert.deepEqual(config.routes, [{ pattern: 'erp.evotecmed.com/connection-probe*', zone_name: 'kavkanabadi.site' }]);
  for (const key of ['d1_databases', 'r2_buckets', 'kv_namespaces', 'services', 'vars', 'triggers']) {
    assert.equal(config[key], undefined, key);
  }
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
});
