import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
import { shortageFixture } from './production-plan-shortages-api.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const previewEntry = 'tests/fixtures/erp-assistant-preview.html';
const runPath = '/__erp-assistant-preview/run';
const actors = { planner: 'SYN-planner', limited: 'SYN-other', expired: 'SYN-preview-expired' };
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

export async function startErpAssistantPreview() {
  const files = await bundlePreview();
  const fixture = shortageFixture({ itemCode: 'ET014' });
  try {
    fixture.sql.exec(`
      UPDATE inventory_catalog SET name='قطعهٔ نمونه' WHERE id='C';
      UPDATE inventory_items SET item_name='قطعهٔ نمونه',current_qty=5 WHERE id='S';
      UPDATE production_plans SET plan_code='AP-DEMO-09-R1',plan_batch_code='AP-DEMO-09',
       plan_month='آذر ۱۴۰۵',product_name='تروکار ۱۰ دوقلو (آزمایشی)',
       target_count=100,bom_revision_id='',bom_revision_no=0 WHERE id='PLAN';
      INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
        VALUES('DEMO-INJ-ROOT','مسئول برنامه‌ریزی','injection-plan',1,1,0,0),
          ('DEMO-INJ-STAGE','مسئول برنامه‌ریزی','injection-plan:shortage',1,0,0,0)
        ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=excluded.can_view,can_record=excluded.can_record;
      INSERT INTO app_sessions(id,user_id,expires_at)
        VALUES('SYN-preview-expired','usr-abdoli',datetime('now','-1 minute'));
    `);
    const refreshSession = fixture.sql.prepare("UPDATE app_sessions SET expires_at=datetime('now','+30 minutes') WHERE id=?");
    const { runErpReadTool } = fixture.load(new URL('../../app/server/erp-read-tools.ts', import.meta.url));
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
            res.setHeader('Set-Cookie', 'bpa_session=' + actor + '; Path=/__erp-assistant-preview; HttpOnly; SameSite=Strict; Max-Age=1800');
          }
          const htmlPath = '/' + previewEntry;
          res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
          return send(res, 200, files.get(htmlPath), mime.get('.html'));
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
      async close() {
        try {
          await new Promise((resolveClose, rejectClose) =>
            listener.close(error => error ? rejectClose(error) : resolveClose()));
        } finally {
          fixture.close();
        }
      },
    };
  } catch (error) {
    fixture.close();
    throw error;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const preview = await startErpAssistantPreview();
  console.log(preview.origin + '/?demo=planner');
  async function close() { await preview.close(); }
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}
