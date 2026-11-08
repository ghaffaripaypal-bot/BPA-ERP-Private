import {readFileSync} from 'node:fs';
import ts from 'typescript';

// Execute the owning modules; fixtures supply only their existing DB/auth
// boundaries. Scope values, validation and management rules stay in production.
function evaluate(relative, imports = {}) {
  const file = new URL('../../' + relative, import.meta.url);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
    fileName: file.pathname,
  }).outputText;
  const loaded = {exports: {}};
  new Function('require', 'module', 'exports', code)((name) => {
    if (!Object.hasOwn(imports, name)) throw new Error('Unbound API v1 dependency: ' + name);
    return imports[name];
  }, loaded, loaded.exports);
  return loaded.exports;
}

export function loadApiV1Auth(runtime) {
  return evaluate('db/api-v1-auth.ts', {'./runtime-schema': runtime});
}

export function loadApiKeyHttp() {
  return evaluate('app/lib/api-key-http.ts');
}

export function loadApiKeyAdmin({runtime, auth, database}) {
  const binding = runtime ?? {getRuntimeD1: () => database.getD1()};
  return evaluate('db/api-key-admin.ts', {
    './runtime-schema': binding,
    './auth': auth,
    './audit': evaluate('db/audit.ts', {'.': database ?? {getD1: binding.getRuntimeD1}}),
    './api-v1-auth': loadApiV1Auth(binding),
    '../app/lib/api-key-contract': evaluate('app/lib/api-key-contract.ts'),
  });
}

export function loadReadApiForTest({runtime, storage}) {
  const cache = new Map();
  const base = new URL('../../', import.meta.url);
  function load(file) {
    if (!file.href.startsWith(base.href)) throw new Error('API test module outside repository');
    if (file.pathname.endsWith('.json')) return JSON.parse(readFileSync(file, 'utf8'));
    if (file.href === new URL('db/runtime-schema.ts', base).href) return runtime;
    if (file.href === new URL('db/audit.ts', base).href) return {writeAudit: async () => {throw new Error('Read API attempted a database audit write');}};
    if (cache.has(file.href)) return cache.get(file.href).exports;
    const loaded = {exports: {}};
    cache.set(file.href, loaded);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
      fileName: file.pathname + '.ts',
    }).outputText;
    new Function('require', 'module', 'exports', code)((name) => {
      if (name === 'cloudflare:workers') return {env: {BPA_FILES: storage}};
      if (!name.startsWith('.')) throw new Error('Unbound read API test dependency: ' + name);
      const target = new URL(name, file);
      if (!/\.(?:ts|mjs|json)$/.test(target.pathname)) target.pathname += '.ts';
      return load(target);
    }, loaded, loaded.exports);
    return loaded.exports;
  }
  return load(new URL('app/api/v1/production-plans/route.ts', base));
}
