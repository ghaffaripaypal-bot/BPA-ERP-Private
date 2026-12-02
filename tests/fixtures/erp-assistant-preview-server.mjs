import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
import { FileBucket } from '../../deployment/node-host/files.mjs';
import { buildLiaraApplicationBundles } from '../../scripts/lib/liara-application-bundles.mjs';
import { erpAssistantFixture, assistantDemoActors as actors, seedAssistantFinishedGoods, seedAssistantGlobalRead } from './erp-assistant-data.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const previewEntry = 'tests/fixtures/erp-assistant-preview.html';
const runPath = '/__erp-assistant-preview/run';
const stockPath = '/__erp-assistant-preview/stock';
const chatPath = '/api/erp-assistant';
const maxBodyBytes = 4096;
const statuses = { AUTH_REQUIRED: 401, ACCESS_DENIED: 403, DATA_CHANGED: 409, ERP_UNAVAILABLE: 503 };
const invalid = { ok: false, error: { code: 'INVALID_ARGUMENTS', message: 'ورودی نمونه معتبر نیست.' } };
const disconnected = { ok: false, error: { code: 'ERP_UNAVAILABLE', message: 'خواندن اطلاعات آزمایشی ممکن نشد.' } };
const mime = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.ttf', 'font/ttf'],
  ['.png', 'image/png'],
]);

async function bundlePreview() {
  const result = await build({
    root, configFile: false, publicDir: false, logLevel: 'error', plugins: [react()],
    build: {
      write: false,
      rolldownOptions: { input: resolve(root, previewEntry) },
    },
  });
  const files = new Map(result.output.map(file => [
    '/' + file.fileName, file.type === 'asset' ? file.source : file.code,
  ]));
  for (const path of ['/fonts/Vazir.ttf', '/favicon-evotec-76fca67a.png']) {
    files.set(path, await readFile(resolve(root, 'public' + path)));
  }
  return files;
}

function send(response, status, body, contentType = 'application/json; charset=utf-8') {
  response.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'private, no-store' });
  response.end(contentType.startsWith('application/json') ? JSON.stringify(body) : body);
}

async function bodyFrom(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length <= maxBodyBytes) chunks.push(chunk);
  }
  if (length > maxBodyBytes) throw Error('Preview body too large');
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const sampleProvider = {
  async *respond({ question, signal, allowGeneral, image }) {
    if (allowGeneral) {
      yield { type: 'delta', text: image ? 'تصویر آزمایشی دریافت شد. ' : 'پیام آزمایشی دریافت شد. ' };
      await wait(250, undefined, { signal });
      yield { type: 'delta', text: 'این پاسخ نمونهٔ محلی است.' };
      return;
    }
    const weekly = question.includes('تزریق');
    const result = yield weekly
      ? { type: 'tool', name: 'injection_weekly_holds', args: { weekDate: '۱۴۰۵/۰۹/۱۴' } }
      : { type: 'tool', name: 'monthly_production_shortages', args: { planCode: 'AP-DEMO-09' } };
    yield { type: 'delta', text: weekly
      ? 'تعداد ردیف‌های معطل‌مانده در هفتهٔ نمونه ' + result.data.totalHeld + ' است. '
      : 'برنامهٔ نمونه ' + result.data.totalPlans + ' ردیف دارد. ' };
    await wait(750, undefined, { signal });
    const reason = weekly ? result.data.held[0]?.reason : result.data.plans[0]?.reasons[0]?.label;
    yield { type: 'delta', text: reason || 'دلیل دیگری در گزارش نمونه ثبت نشده است.' };
  },
};

const globalSampleProvider = {
  async *respond(args) {
    const { question, signal } = args;
    if (!question.includes('10e2ghulu') && !question.includes('فورسپس')) return yield* sampleProvider.respond(args);
    const stock = question.includes('فورسپس');
    await wait(350, undefined, { signal });
    const discovery = yield { type: 'tool', name: 'erp_search', args: {
      query: stock ? 'فورسپس ۲۳' : '10e2ghulu', kinds: ['products'],
    } };
    const match = discovery?.data?.matches?.[0];
    if (!match || discovery.data.matches.length !== 1) throw Error('Expected one authorized preview entity');
    await wait(500, undefined, { signal });
    if (!stock) {
      yield { type: 'delta', text: `۱۰ دوقلو به «${match.name}» با کد ${match.code} اشاره می‌کند.` };
      return;
    }
    const report = yield { type: 'tool', name: 'warehouse_stock_summary', args: { kind: match.kind, code: match.code } };
    const counts = new Intl.NumberFormat('fa-IR');
    const names = { finished: 'محصول نهایی', bulk: 'فله' };
    if (report?.data?.rows?.length !== 2) throw Error('Expected two authorized preview stock rows');
    const rows = report.data.rows.map(row => `• ${names[row.stage] ?? row.stage} در ${row.warehouseName}، ${counts.format(row.quantity)} ${row.unit}`);
    yield { type: 'delta', text: `ماندهٔ فیزیکی «${match.name}» در انبارهای مجاز نمونه:\n` };
    await wait(350, undefined, { signal });
    yield { type: 'delta', text: rows.join('\n') };
  },
};

async function forwardAssistant(req, res, reqUrl, handlers) {
  if (!['GET', 'HEAD', 'POST', 'DELETE'].includes(req.method) || !handlers[req.method]) return send(res, 405, invalid);
  const disconnected = new AbortController();
  res.once('close', () => { if (!res.writableEnded) disconnected.abort(); });
  const headers = new Headers();
  for (const name of ['cookie', 'origin', 'content-type', 'sec-fetch-site', 'content-length', 'idempotency-key', 'x-bpa-assistant-filename']) {
    if (typeof req.headers[name] === 'string') headers.set(name, req.headers[name]);
  }
  const request = new Request(reqUrl, {
    method: req.method, headers, signal: disconnected.signal,
    ...((req.method === 'POST' || req.method === 'DELETE') && { body: Readable.toWeb(req), duplex: 'half' }),
  });
  const response = await handlers[req.method](request);
  if (res.destroyed) return;
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body) await pipeline(Readable.fromWeb(response.body), res);
  else res.end();
}

export async function startErpAssistantPreview({ provider, withHistory = false, withFinishedGoods = false, withGlobalRead = false, withBundledPdf = false, seed } = {}) {
  const files = await bundlePreview();
  const temp = resolve(tmpdir());
  const folder = withHistory ? await mkdtemp(join(temp, 'bpa-assistant-preview-')) : null;
  const bucket = folder ? new FileBucket(folder) : null;
  const environment = bucket ? {
    BPA_FILES: bucket,
    BPA_ERP_ASSISTANT_ENABLED: '1',
    // Availability checks configuration only. All replies come from the injected synthetic provider.
    BPA_ERP_ASSISTANT_OPENAI_API_KEY: 'sk-proj-synthetic_preview_00000',
  } : undefined;
  let fixture, exportStage;
  async function closeFixture() {
    try {
      fixture?.close();
    } finally {
      if (folder && dirname(folder) === temp && basename(folder).startsWith('bpa-assistant-preview-')) {
        await rm(folder, { recursive: true });
      }
      if (exportStage && dirname(exportStage) === resolve(root, 'output') && basename(exportStage).startsWith('bpa-assistant-export-')) {
        await rm(exportStage, { recursive: true });
      }
    }
  }
  try {
    await bucket?.init();
    fixture = erpAssistantFixture(environment);
    if (withGlobalRead) seedAssistantGlobalRead(fixture);
    else if (withFinishedGoods) seedAssistantFinishedGoods(fixture);
    seed?.(fixture);
    const refreshSession = fixture.sql.prepare("UPDATE app_sessions SET expires_at=datetime('now','+30 minutes') WHERE id=?");
    const { runErpReadTool } = fixture.load(new URL('../../app/server/erp-read-tools.ts', import.meta.url));
    const { createErpAssistantRoutes } = fixture.load(new URL('../../app/server/erp-assistant-response.ts', import.meta.url));
    const globalRead = withGlobalRead && fixture.load(new URL('../../app/server/erp-assistant-global-read.ts', import.meta.url));
    const routes = new Map();
    let persistence;
    if (withHistory) {
      const history = fixture.load(new URL('../../app/server/erp-assistant-history.ts', import.meta.url));
      const images = fixture.load(new URL('../../app/server/erp-assistant-images.ts', import.meta.url));
      persistence = {
        begin: history.beginAssistantTurn,
        complete: history.completeAssistantTurn,
        fail: history.failAssistantTurn,
        readImage: images.readAssistantImage,
        previousReport: history.readAssistantPreviousReport,
      };
      routes.set(chatPath + '/history', fixture.load(new URL('../../app/api/erp-assistant/history/route.ts', import.meta.url)));
      routes.set(chatPath + '/image', fixture.load(new URL('../../app/api/erp-assistant/image/route.ts', import.meta.url)));
      const sourceExport = fixture.load(new URL('../../app/api/erp-assistant/export/route.ts', import.meta.url));
      if (withBundledPdf) {
        const output = resolve(root, 'output');
        await mkdir(output, { recursive: true });
        exportStage = await mkdtemp(join(output, 'bpa-assistant-export-'));
        const environmentFile = join(exportStage, 'environment.mjs');
        await copyFile(resolve(root, 'deployment/node-host/environment.mjs'), environmentFile);
        await buildLiaraApplicationBundles({root, stage:exportStage});
        const { env } = await import(pathToFileURL(environmentFile).href);
        Object.assign(env, environment, { DB: fixture.db });
        const { routes: bundledRoutes } = await import(pathToFileURL(join(exportStage, 'routes.mjs')).href);
        const packaged = bundledRoutes[chatPath + '/export'];
        const getExport = (request, method) => {
          const route = new URL(request.url).searchParams.get('format') === 'pdf' ? packaged : sourceExport;
          return route[method](request);
        };
        routes.set(chatPath + '/export', { HEAD: request => getExport(request, 'HEAD'), GET: request => getExport(request, 'GET') });
      } else {
        routes.set(chatPath + '/export', sourceExport);
      }
      routes.set(chatPath + '/aliases', fixture.load(new URL('../../app/api/erp-assistant/aliases/route.ts', import.meta.url)));
    }
    routes.set(chatPath, createErpAssistantRoutes(provider ?? (withGlobalRead ? globalSampleProvider : sampleProvider), { reserve: async () => {} }, undefined, persistence));
    let origin;
    const listener = createServer(async (req, res) => {
      if (!origin || req.headers.host !== new URL(origin).host) return send(res, 403, invalid);
      try {
        const url = new URL(req.url, origin);
        if (url.pathname === '/') {
          if (req.method !== 'GET') return send(res, 405, invalid);
          const demo = url.searchParams.get('demo');
          const actor = Object.hasOwn(actors, demo) ? actors[demo] : '';
          if (actor) {
            if (demo !== 'expired') refreshSession.run(actor);
            res.setHeader('Set-Cookie', ['/__erp-assistant-preview', chatPath].map(path =>
              'bpa_session=' + actor + '; Path=' + path + '; HttpOnly; SameSite=Strict; Max-Age=1800'));
          }
          const htmlPath = '/' + previewEntry;
          res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
          return send(res, 200, files.get(htmlPath), mime.get('.html'));
        }
        if (routes.has(url.pathname)) return await forwardAssistant(req, res, url, routes.get(url.pathname));
        if (globalRead && url.pathname === stockPath) {
          if (req.method !== 'GET') return send(res, 405, invalid);
          const request = new Request(url, { headers: { cookie: req.headers.cookie || '' } });
          const result = await globalRead.readAssistantGlobalTool(request, 'warehouse_stock_summary', { kind: 'products', code: 'PA-BF-23' });
          return send(res, 200, result.output.data);
        }
        if (url.pathname !== runPath) {
          const contentType = mime.get(extname(url.pathname));
          if (!contentType || !files.has(url.pathname) || url.pathname === '/' + previewEntry) return send(res, 404, invalid);
          if (req.method !== 'GET') return send(res, 405, invalid);
          return send(res, 200, files.get(url.pathname), contentType);
        }
        if (req.method !== 'POST') return send(res, 405, invalid);
        if (req.headers.origin !== origin) return send(res, 403, invalid);
        if (req.headers['content-type']?.split(';', 1)[0] !== 'application/json') return send(res, 400, invalid);
        let call;
        try {
          call = await bodyFrom(req);
        } catch {
          return send(res, 400, invalid);
        }
        const abort = new AbortController();
        res.once('close', () => { if (!res.writableEnded) abort.abort(); });
        const session = new Request(origin + runPath, { headers: { cookie: req.headers.cookie || '' }, signal: abort.signal });
        const result = await runErpReadTool(session, call);
        if (!res.destroyed) send(res, result.ok ? 200 : (statuses[result.error.code] || 400), result);
      } catch {
        if (!res.destroyed) send(res, 503, disconnected);
      }
    });
    await once(listener.listen({ host: '127.0.0.1', port: 0 }), 'listening');
    origin = 'http://127.0.0.1:' + listener.address().port;
    return {
      origin,
      revokeMonthly() {
        fixture.sql.prepare("UPDATE role_permissions SET can_view=0 WHERE view_id='plan' AND role_title=?").run('مسئول برنامه‌ریزی');
      },
      async close() {
        try {
          await new Promise((resolveClose, rejectClose) =>
            listener.close(error => error ? rejectClose(error) : resolveClose()));
        } finally {
          await closeFixture();
        }
      },
    };
  } catch (error) {
    await closeFixture();
    throw error;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const preview = await startErpAssistantPreview({ withHistory: true, withGlobalRead: true });
  console.log(preview.origin + '/?demo=stock&mode=chat');
  async function close() { await preview.close(); }
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}
