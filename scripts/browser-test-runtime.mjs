import { access, mkdir } from 'node:fs/promises';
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
const artifacts = process.env.BPA_BROWSER_ARTIFACT_ROOT && path.resolve(process.env.BPA_BROWSER_ARTIFACT_ROOT);
function wrapPage(page) {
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
chromium.launch = async (options = {}) => {
  const browser = await launch({ ...(channel && !options.executablePath ? { channel } : {}), ...options });
  const newPage = browser.newPage.bind(browser), newContext = browser.newContext.bind(browser);
  browser.newPage = async (...args) => wrapPage(await newPage(...args));
  browser.newContext = async (...args) => {
    const context = await newContext(...args), newPage = context.newPage.bind(context);
    context.newPage = async (...pageArgs) => wrapPage(await newPage(...pageArgs));
    return context;
  };
  return browser;
};
