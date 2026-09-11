import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const files = readdirSync('tests').filter(file => file.endsWith('.test.mjs') && !file.endsWith('.browser.test.mjs'));
const result = spawnSync(process.execPath, ['--test', ...files.map(file => `tests/${file}`)], { stdio: 'inherit' });
process.exit(result.status ?? 1);
