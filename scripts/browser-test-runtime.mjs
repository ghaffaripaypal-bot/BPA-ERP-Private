import { access, mkdir, mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Historical browser tests use both a package import and the desktop runtime.
// Set BPA_PLAYWRIGHT_MODULE explicitly on CI when Playwright is not installed locally.
let playwright;
const candidates = [process.env.BPA_PLAYWRIGHT_MODULE, 'playwright',
  process.env.USERPROFILE && pathToFileURL(path.join(process.env.USERPROFILE,
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href].filter(Boolean);
for (const candidate of candidates) {
  try { playwright = await import(candidate); process.env.BPA_PLAYWRIGHT_MODULE = candidate; break; }
  catch (error) { if (candidate === process.env.BPA_PLAYWRIGHT_MODULE) throw error; }
}
if (!playwright) throw new Error('Playwright unavailable. Install it or set BPA_PLAYWRIGHT_MODULE.');

let channel = process.env.BPA_BROWSER_CHANNEL;
if (!channel && process.platform === 'win32') {
  for (const [name, executable] of [
    ['msedge', path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe')],
    ['chrome', path.join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe')],
  ]) { try { await access(executable); channel = name; break; } catch { /* best-effort: failure is intentionally ignored */ } }
}
if (channel) process.env.BPA_BROWSER_CHANNEL = channel;
const { chromium } = playwright;
const launch = chromium.launch.bind(chromium);
const connect = chromium.connect.bind(chromium);
const artifacts = process.env.BPA_BROWSER_ARTIFACT_ROOT && path.resolve(process.env.BPA_BROWSER_ARTIFACT_ROOT);
const sharedEndpoint = process.env.BPA_BROWSER_WS_ENDPOINT;
// Vite's dev client reports a closed HMR WebSocket when a fixture server runs
// without HMR. That is fixture noise, never an application error, so listeners
// for page errors and console messages do not see it.
const hmrNoise = /WebSocket closed without opened|failed to connect to websocket/i;
function quietHmr(page) {
  const on = page.on.bind(page);
  page.on = (event, listener) => {
    if (event === 'pageerror') return on(event, error => { if (!hmrNoise.test(String(error?.message ?? error))) listener(error); });
    if (event === 'console') return on(event, message => { if (!hmrNoise.test(message.text())) listener(message); });
    if (event === 'download') return on(event, download => listener(remoteDownload(download)));
    return on(event, listener);
  };
  return page;
}
// A shared (connected) browser cannot expose download.path(); save a local copy instead.
let remoteDownloadPatched = false;
function remoteDownload(download) {
  if (!sharedEndpoint || !download || remoteDownloadPatched) return download;
  Object.getPrototypeOf(download).path = async function () {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'bpa-download-'));
    const target = path.join(directory, this.suggestedFilename() || 'download');
    await this.saveAs(target);
    return target;
  };
  remoteDownloadPatched = true;
  return download;
}
function wrapPage(page) {
  quietHmr(page);
  const waitForEvent = page.waitForEvent.bind(page);
  page.waitForEvent = async (event, ...rest) => {
    const value = await waitForEvent(event, ...rest);
    return event === 'download' ? remoteDownload(value) : value;
  };
  if (!artifacts) return page;
  const screenshot = page.screenshot.bind(page);
  page.screenshot = async (options = {}) => {
    // Historical evidence belongs in this run's output, not tracked release docs.
    if (options.path && path.resolve(options.path).replaceAll('\\', '/').includes('/docs/releases/')) {
      await mkdir(artifacts, { recursive: true });
      options = { ...options, path: path.join(artifacts, path.basename(options.path)) };
    }
    return screenshot(options);
  };
  return page;
}
function wrapBrowser(browser) {
  const newPage = browser.newPage.bind(browser), newContext = browser.newContext.bind(browser);
  browser.newPage = async (...args) => wrapPage(await newPage(...args));
  browser.newContext = async (...args) => {
    const context = await newContext(...args), newPage = context.newPage.bind(context);
    context.newPage = async (...pageArgs) => wrapPage(await newPage(...pageArgs));
    return context;
  };
  return browser;
}
chromium.launch = async (options = {}) => {
  // A shared Playwright server keeps one browser process for the whole run.
  // browser.close() on a connected client only drops that connection.
  if (sharedEndpoint) {
    return wrapBrowser(await connect(sharedEndpoint, options.timeout ? { timeout: options.timeout } : {}));
  }
  return wrapBrowser(await launch({ ...(channel && !options.executablePath ? { channel } : {}), ...options }));
};
export { channel, sharedEndpoint };
