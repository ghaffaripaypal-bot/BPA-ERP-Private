import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const windows = process.platform === 'win32';
const minutes = 60_000;
let activeChild;
let interrupted;

function stopSuite(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (windows) {
    const stopped = spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 });
    if (stopped.status !== 0) child.kill();
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
  }
}

function runSuite(name, args, timeoutMs) {
  return new Promise(resolve => {
    const child = activeChild = spawn(process.execPath, args, {
      cwd: root, stdio: 'inherit', windowsHide: true, detached: !windows,
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      console.error(name + ' suite exceeded its process watchdog.');
      stopSuite(child);
    }, timeoutMs);
    function finish(passed) {
      clearTimeout(timer);
      activeChild = undefined;
      resolve(passed && !timedOut);
    }
    child.once('error', error => { console.error(error.message); finish(false); });
    child.once('exit', code => finish(code === 0));
  });
}

const interrupt = signal => { interrupted = signal; stopSuite(activeChild); };
const onInt = () => interrupt('SIGINT');
const onTerm = () => interrupt('SIGTERM');
process.once('SIGINT', onInt);
process.once('SIGTERM', onTerm);
try {
  const unit = await runSuite('Unit', ['scripts/test-unit.mjs'], 30 * minutes);
  const browser = interrupted ? false : await runSuite('Browser', ['scripts/test-browser.mjs', '--allow-skips'], 240 * minutes);
  process.exitCode = interrupted ? (interrupted === 'SIGINT' ? 130 : 143) : unit && browser ? 0 : 1;
} finally {
  process.removeListener('SIGINT', onInt);
  process.removeListener('SIGTERM', onTerm);
}
