import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--node-host-only')) throw Error('Expected --node-host-only or no arguments');
const nodeHostOnly = args[0] === '--node-host-only';
const concurrency = process.env.BPA_TEST_CONCURRENCY;
if (concurrency !== undefined && !/^[12]$/.test(concurrency)) throw Error('BPA_TEST_CONCURRENCY must be 1 or 2');

function probeNodeHost() {
  return spawnSync(process.execPath, ['-e', `
    const hostRequire = require('node:module').createRequire(require('node:path').resolve('deployment/node-host/package.json'));
    const Database = hostRequire('better-sqlite3');
    const db = new Database(':memory:');
    try {
      if (db.prepare('SELECT 1 AS ok').get().ok !== 1) throw Error('Native SQLite probe failed');
    } finally {
      db.close();
    }
    hostRequire('sharp');
  `], { cwd: root, encoding: 'utf8' });
}

function installNodeHost(extraArgs = []) {
  const npmArgs = ['--prefix', 'deployment/node-host', 'ci', '--no-audit', '--no-fund', ...extraArgs];
  const options = { cwd: root, stdio: 'inherit' };
  return process.platform === 'win32'
    ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'npm', ...npmArgs], options)
    : spawnSync('npm', npmArgs, options);
}

let probe = probeNodeHost();
if (probe.status !== 0) {
  console.log('Installing locked Node-host test dependencies');
  const unpack = installNodeHost(['--ignore-scripts']);
  if (unpack.error) throw unpack.error;
  if (unpack.status !== 0) process.exit(unpack.status ?? 1);
  // Some platforms ship a working native binding in the package itself.
  probe = probeNodeHost();
}

if (probe.status !== 0) {
  console.log('Building Node-host dependencies through their npm install lifecycle');
  const install = installNodeHost();
  if (install.error) throw install.error;
  if (install.status !== 0) process.exit(install.status ?? 1);
  probe = probeNodeHost();
  if (probe.status !== 0) {
    console.error(probe.error || probe.stderr || 'Node-host native dependencies did not load after npm ci');
    process.exit(probe.status ?? 1);
  }
}

const files = readdirSync(new URL('../tests/', import.meta.url)).filter(file =>
  file.endsWith('.test.mjs') && !file.endsWith('.browser.test.mjs') && (!nodeHostOnly || file.startsWith('node-host-')));
const result = spawnSync(process.execPath, ['--test', ...(concurrency === undefined ? [] : ['--test-concurrency=' + concurrency]), ...files.map(file => `tests/${file}`)], { cwd: root, stdio: 'inherit' });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
