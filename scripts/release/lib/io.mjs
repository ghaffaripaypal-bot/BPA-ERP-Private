import fs from 'node:fs/promises';
import path from 'node:path';

export const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
export const assert = (condition, code) => { if (!condition) throw Error(code); };

export async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

export async function writeExclusive(file, data) {
  await fs.mkdir(path.dirname(file), {recursive: true});
  await fs.writeFile(file, JSON.stringify(data, null, 2) + '\n', {flag: 'wx', mode: 0o600});
  return file;
}

export function safeProvider(context) {
  const provider = {...context.provider};
  delete provider.account;
  delete provider.token;
  return provider;
}

export function remoteCall(fn, argument, extra = '') {
  return '(' + fn.toString() + ')(' + JSON.stringify(argument) + extra + ').then(r=>console.log("BPA_RELEASE_RESULT "+JSON.stringify(r))).catch(e=>console.log("BPA_RELEASE_RESULT "+JSON.stringify({ok:false,verified:false,code:/^[A-Z0-9_]+$/.test(e.message)?e.message:"REMOTE_CALL_FAILED"})));';
}
