import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import {
  HELP,
  parseBrowserTestArgs,
  resolveBrowserFiles,
} from './lib/browser-test-plan.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}
const plan = parseBrowserTestArgs(args);
const files = resolveBrowserFiles(plan, {root});
const out = path.resolve(root, plan.output);
if (!out.startsWith(path.resolve(root, 'output') + path.sep)) throw Error('--output must be inside repository output/');
await fs.mkdir(out, { recursive: true });
const hash = async file => createHash('sha256').update(await fs.readFile(file)).digest('hex');
const proof = {
  started: new Date().toISOString(),
  files,
  localFixturePorts: [4185, 63337],
  tests: [],
  timeoutMs: plan.timeoutMs,
  allowSkips: plan.allowSkips,
  jobs: plan.jobs,
  sharedBrowser: plan.sharedBrowser,
  areas: plan.areas,
  changed: plan.changed,
  note: 'Per-test declared timeouts are preserved. Watchdog failures always fail this run.',
};
const sourceInputs = {};
for (const key of ['BPA_BOM_STAGE_SOURCE', 'BPA_READY_COPY_SOURCE']) {
  if (process.env[key]) sourceInputs[key] = { path: path.resolve(process.env[key]), sha256: await hash(process.env[key]) };
}
proof.sourceInputs = sourceInputs;
await import('./browser-test-runtime.mjs');
const vite = await createServer({ root, configFile: path.join(root, 'tests/fixtures/operation-vite.config.mjs'),
  cacheDir: path.join(out, 'vite-cache'), css: { postcss: { plugins: [] } },
  optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'xlsx-js-style', 'qrcode'] },
  server: { host: '127.0.0.1', port: 4185, strictPort: true, hmr: false, watch: null } });
let proxy, browserServer, interrupted = false;
const children = new Set();
function terminateChildren() {
  for (const child of children) {
    if (child.exitCode !== null) continue;
    if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else child.kill('SIGTERM');
  }
}
const interrupt = () => { interrupted = true; terminateChildren(); };
process.on('SIGINT', interrupt); process.on('SIGTERM', interrupt);

async function startSharedBrowser() {
  if (!plan.sharedBrowser) return null;
  const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
  const channel = process.env.BPA_BROWSER_CHANNEL;
  const server = await chromium.launchServer({
    headless: true,
    ...(channel ? { channel } : {}),
  });
  process.env.BPA_BROWSER_WS_ENDPOINT = server.wsEndpoint();
  proof.sharedBrowserEndpoint = 'configured';
  return server;
}

let writing = Promise.resolve();
function saveProof() {
  writing = writing.then(() => fs.writeFile(path.join(out, 'summary.json'), JSON.stringify(proof, null, 2)));
  return writing;
}

async function runFile(file) {
  const source = path.join(root, 'tests', file), started = Date.now(), sourceBefore = await hash(source);
  // Some acceptance files declare a 30-minute test. The watchdog is a
  // process-lifecycle guard, so allow every declared timeout plus teardown.
  const declaredTimeouts = [...(await fs.readFile(source, 'utf8')).matchAll(/\btimeout\s*:\s*(\d+)/g)].map(match => Number(match[1]));
  const watchdogMs = Math.max(plan.timeoutMs, declaredTimeouts.reduce((sum, value) => sum + value, 60000));
  const log = path.join(out, file + '.log'), artifacts = path.join(out, file.replace('.browser.test.mjs', ''));
  const handle = await fs.open(log, 'w'); let timedOut = false, exit;
  console.log('RUN ' + file);
  try {
    exit = await new Promise((resolve, reject) => {
      const env = { ...process.env, BPA_BROWSER_ARTIFACT_ROOT: artifacts };
      // report-plan-scope owns a dedicated SQLite API middleware and starts
      // its own fixture server; do not bind BPA_SCOPE_PREVIEW here.
      for (const key of ['BPA_FIXTURE_ORIGIN', 'BPA_REPORT_PREVIEW', 'BPA_BROWSER_ORIGIN', 'BPA_BANK_TEST_BASE',
        'BPA_02222_PREVIEW', 'BPA_CHAT_PREVIEW_URL', 'BPA_02217_PREVIEW', 'BPA_PREVIEW_ORIGIN', 'BPA_UIUX_PREVIEW', 'BPA_BROWSER_BASE_URL']) {
        env[key] = 'http://127.0.0.1:4185';
      }
      if (!plan.sharedBrowser) delete env.BPA_BROWSER_WS_ENDPOINT;
      const child = spawn(process.execPath, ['--import', pathToFileURL(path.join(root, 'scripts/browser-test-runtime.mjs')).href,
        '--test', '--test-reporter=tap', '--test-force-exit', source], {
        cwd: root, windowsHide: true, env,
        stdio: ['ignore', handle.fd, handle.fd],
      });
      children.add(child);
      const timer = setTimeout(() => {
        timedOut = true;
        // Only this runner's timed-out child tree is terminated.
        if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        else child.kill('SIGTERM');
      }, watchdogMs);
      child.once('error', error => { clearTimeout(timer); children.delete(child); reject(error); });
      child.once('exit', code => { clearTimeout(timer); children.delete(child); resolve(code); });
    });
  } finally { await handle.close(); }
  const text = await fs.readFile(log, 'utf8'), skipped = Number(text.match(/^# skipped (\d+)$/m)?.[1] || 0);
  const tests = Number(text.match(/^# tests (\d+)$/m)?.[1] || 0), sourceUnchanged = sourceBefore === await hash(source);
  const passed = exit === 0 && !timedOut && (plan.allowSkips || !skipped) && tests > 0 && sourceUnchanged;
  const record = { file, exit, passed, timedOut, watchdogMs, tests, skipped, sourceUnchanged, sourceSha256: sourceBefore, durationMs: Date.now() - started, log };
  proof.tests.push(record);
  await saveProof();
  console.log((passed ? 'PASS ' : 'FAIL ') + file + ' ' + record.durationMs + 'ms' + (skipped ? ' (' + skipped + ' skipped)' : ''));
  return record;
}

async function runFiles(queue) {
  const pending = [...queue];
  const results = [];
  async function worker() {
    while (pending.length && !interrupted) {
      const file = pending.shift();
      results.push(await runFile(file));
    }
  }
  const jobs = Math.max(1, Math.min(plan.jobs, queue.length));
  await Promise.all(Array.from({ length: jobs }, () => worker()));
  const order = new Map(queue.map((file, index) => [file, index]));
  proof.tests.sort((left, right) => (order.get(left.file) ?? 0) - (order.get(right.file) ?? 0));
  return proof.tests;
}

try {
  await vite.listen();
  proxy = http.createServer((request, response) => {
    const upstream = http.request({ hostname: '127.0.0.1', port: 4185, path: request.url, method: request.method, headers: request.headers }, result => {
      response.writeHead(result.statusCode, result.headers); result.pipe(response);
    });
    upstream.on('error', error => { response.writeHead(502); response.end(error.message); }); request.pipe(upstream);
  });
  await new Promise((resolve, reject) => { proxy.once('error', reject); proxy.listen(63337, '127.0.0.1', resolve); });
  browserServer = await startSharedBrowser();
  proof.tests = await runFiles(files);
  if (interrupted) proof.tests = proof.tests.concat(files.filter(file => !proof.tests.some(test => test.file === file)).map(file => ({ file, passed: false, interrupted: true })));
  proof.finished = new Date().toISOString();
  proof.interrupted = interrupted;
  proof.sourceInputsUnchanged = (await Promise.all(Object.values(sourceInputs).map(async source => source.sha256 === await hash(source.path)))).every(Boolean);
  proof.failedFiles = proof.tests.filter(test => !test.passed).map(test => test.file);
  proof.skippedTests = proof.tests.reduce((count, test) => count + (test.skipped || 0), 0);
  await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify(proof, null, 2));
  console.log(JSON.stringify({ output: out, files: files.length, jobs: plan.jobs, sharedBrowser: plan.sharedBrowser, failedFiles: proof.failedFiles, skippedTests: proof.skippedTests }));
  if (proof.failedFiles.length || interrupted || !proof.sourceInputsUnchanged) process.exitCode = 1;
} finally {
  process.off('SIGINT', interrupt); process.off('SIGTERM', interrupt);
  terminateChildren();
  if (browserServer) await browserServer.close();
  if (proxy?.listening) { proxy.closeAllConnections(); await new Promise(resolve => proxy.close(resolve)); }
  await vite.close();
}
