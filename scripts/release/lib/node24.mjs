import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function versionOf(executable) {
  try {
    const text = execFileSync(executable, ['--version'], {encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']}).trim();
    return text;
  } catch { return ''; }
}

export function isNode24(version) {
  return /^v24\./.test(String(version || ''));
}

export function resolveNode24({env = process.env, execPath = process.execPath, version = process.version} = {}) {
  const pinned = env.BPA_NODE24;
  if (pinned) {
    if (!isNode24(versionOf(pinned))) throw Error('NODE24_REQUIRED');
    return pinned;
  }
  if (isNode24(version)) return execPath;
  const pathEntries = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  for (const directory of pathEntries) {
    for (const name of ['node.exe', 'node']) {
      const candidate = path.join(directory, name);
      if (fs.existsSync(candidate) && isNode24(versionOf(candidate))) return candidate;
    }
  }
  throw Error('NODE24_REQUIRED');
}
