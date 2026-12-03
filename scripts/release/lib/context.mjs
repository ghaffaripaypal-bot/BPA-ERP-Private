import fs from 'node:fs/promises';
import os from 'node:os';
import {constants} from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {hash, loadPlatform} from './identity.mjs';
import {environmentFingerprint} from './deepseek-activation.mjs';

const releaseAccount = 'ghaffaripaypal';

export function assertMountedTokenIdentity(user, expectedEmail) {
  const email = String(expectedEmail || '').trim().toLowerCase();
  if (!user?.emailVerifiedAt || !email || email.split('@')[0] !== releaseAccount
      || email !== String(user.email || '').trim().toLowerCase() || !/^[^@\s]+@[^@\s]+$/.test(email)) {
    throw Error('CURRENT_DESIGNATED_ACCOUNT_REQUIRED');
  }
}

export async function loadLiaraToken(tokenFile = process.env.BPA_LIARA_TOKEN_FILE) {
  if (tokenFile !== undefined) {
    if (process.platform !== 'linux' || !path.isAbsolute(tokenFile)) throw Error('PRIVATE_LIARA_TOKEN_FILE_REQUIRED');
    const file = await fs.open(tokenFile, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0 || !stat.size || stat.size > 16384) {
        throw Error('PRIVATE_LIARA_TOKEN_FILE_REQUIRED');
      }
      const token = (await file.readFile('utf8')).trim();
      if (!token || /\s/.test(token)) throw Error('PRIVATE_LIARA_TOKEN_FILE_REQUIRED');
      return {account: releaseAccount, token, mounted: true};
    } finally {
      await file.close();
    }
  }
  const auth = JSON.parse(await fs.readFile(path.join(os.homedir(), '.liara-auth.json'), 'utf8'));
  const entry = Object.entries(auth.accounts || {}).find(([, value]) => value.current === true);
  if (entry?.[0] !== releaseAccount || !entry[1].api_token) throw Error('CURRENT_DESIGNATED_ACCOUNT_REQUIRED');
  return {account: entry[0], token: entry[1].api_token};
}

export async function createContext(repo, {publicationCapacity = true, remoteTimeoutMs = 45000} = {}) {
  const platform = await loadPlatform(repo);
  const {account, token, mounted} = await loadLiaraToken();
  const requireCli = createRequire(pathToFileURL(path.join(repo, 'deployment/liara-tools/package.json')));
  const {createReleaseRemote} = await import(pathToFileURL(path.join(repo, 'scripts/lib/liara-release-exec.mjs')).href);
  const {assertMaintenanceQuota, assertRollbackCapacity} = await import(pathToFileURL(path.join(repo, 'scripts/lib/liara-publication-safety.mjs')).href);
  async function api(endpoint, {method = 'GET', body} = {}) {
    if (!/^\/v[12]\/[a-zA-Z0-9_/?=&.-]+$/.test(endpoint)) throw Error('API_PATH');
    const response = await fetch('https://api.liara.ir' + endpoint, {
      method,
      ...(body?.envs ? {redirect: 'error'} : {}),
      headers: {Authorization: 'Bearer ' + token, ...(body ? {'Content-Type': 'application/json'} : {})},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw Error('PROVIDER_' + method + '_' + response.status);
    return response.json();
  }
  const remote = createReleaseRemote({WebSocket: requireCli('ws'), token, timeoutMs: remoteTimeoutMs});
  const longRemote = createReleaseRemote({WebSocket: requireCli('ws'), token, timeoutMs: 180000});
  const [{project}, history, me] = await Promise.all([
    api('/v1/projects/' + platform.app),
    api('/v1/projects/' + platform.app + '/releases?page=1&count=100'),
    api('/v1/me'),
  ]);
  if (mounted) assertMountedTokenIdentity(me.user, process.env.BPA_LIARA_VERIFIED_EMAIL);
  const vars = new Map((project.envs || []).map(row => [row.key, row.value]));
  if (project.project_id !== platform.app || project.status !== 'ACTIVE' || project.scale !== 1 || project.zeroDowntime !== false || vars.get('BPA_ENVIRONMENT') !== 'liara-production' || vars.get('BPA_PRODUCTION_ENABLED') !== '1') {
    throw Error('PRODUCTION_CONFIG_CHANGED');
  }
  const bundle = me?.plans?.projectBundlePlans?.[project.planID]?.[project.bundlePlanID];
  const quotaBase = publicationCapacity ? assertRollbackCapacity(assertMaintenanceQuota({project, maxDaily: bundle?.maxDeploymentCountInDay, releases: history.releases})) : null;
  const todayTehran = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
  const usedTodayTehran = history.releases.filter(row => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(row.createdAt)) === todayTehran).length;
  const latest = history.releases[0];
  const disks = (latest.disks || []).map(disk => ({name: disk.name, mountTo: disk.mountTo})).sort((a, b) => a.mountTo.localeCompare(b.mountTo));
  const config = {disks, port: latest.port, type: latest.projectType, scale: project.scale, zeroDowntime: project.zeroDowntime, planID: project.planID, bundlePlanID: project.bundlePlanID, networkId: project.network?._id, hourlyPrice: project.hourlyPrice, bundleHourlyPrice: project.bundleHourlyPrice};
  if (config.type !== 'docker' || config.port !== 3000 || JSON.stringify(disks) !== JSON.stringify([{name: 'erp-data', mountTo: '/app/backup-volume'}, {name: 'erp-production', mountTo: '/app/data'}])) {
    throw Error('PROVIDER_DISKS_PORT_TYPE');
  }
  const envFingerprint = environmentFingerprint(vars);
  const quota = quotaBase ? {...quotaBase, todayTehran, usedTodayTehran, providerDayBasis: 'UTC guard; Tehran count reported separately'} : {todayTehran, usedTodayTehran, providerDayBasis: 'UTC guard; Tehran count reported separately'};
  const provider = {
    at: new Date().toISOString(),
    account,
    project: {app: platform.app, status: project.status, scale: project.scale, zeroDowntime: project.zeroDowntime, planID: project.planID, bundlePlanID: project.bundlePlanID},
    germanyBuilderIncluded: bundle?.germanyBuilder === true,
    config,
    envFingerprint,
    configFingerprint: hash(JSON.stringify(config)),
    quota,
    currentRelease: history.currentRelease,
    latest: {id: latest._id, tag: latest.tag, state: latest.state, message: latest.message, createdAt: latest.createdAt},
    allRecentTerminal: history.releases.every(row => ['READY', 'FAILED', 'CANCELED', 'CANCELLED'].includes(row.state)),
  };
  return {api, remote, longRemote, vars, account, project, history, quota, provider, token, app: platform.app, origin: platform.origin};
}
