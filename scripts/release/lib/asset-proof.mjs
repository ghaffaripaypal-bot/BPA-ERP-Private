import {createHash} from 'node:crypto';
import {classifyPackageAssets, checkAssetObservation} from './asset-exposure.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');

export async function publicProof(origin, files, remote, counts) {
  const policy = classifyPackageAssets(files);
  if (policy.all.length !== counts.all || policy.publicAssets.length !== counts.public || policy.privateMetadata.length !== counts.private || counts.private !== 2) {
    throw Error('EXACT_ASSET_COUNTS_REQUIRED');
  }
  const privateFiles = policy.privateMetadata;
  const stored = await remote(`(async()=>{const fs=require('node:fs/promises'),C=require('node:fs').constants,h=b=>require('node:crypto').createHash('sha256').update(b).digest('hex'),expected=${JSON.stringify(privateFiles)},files=[];
 for(const row of expected){const file='/app/'+row.path;try{const first=await fs.lstat(file),real=await fs.realpath(file);if(!first.isFile()||first.isSymbolicLink()||real!==file)throw Error('TYPE');const handle=await fs.open(file,C.O_RDONLY|C.O_NOFOLLOW);try{const a=await handle.stat(),actualSha256=h(await handle.readFile()),b=await fs.lstat(file),realAfter=await fs.realpath(file);files.push({path:row.path,regular:a.isFile(),noSymlink:!b.isSymbolicLink()&&real===file&&realAfter===file,stableFile:first.dev===a.dev&&first.ino===a.ino&&first.size===a.size&&a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs,actualSha256});}finally{await handle.close();}}catch{files.push({path:row.path,regular:false,noSymlink:false,stableFile:false,actualSha256:null});}}
 console.log('BPA_RELEASE_RESULT '+JSON.stringify({files,readOnly:true}));})().catch(()=>{console.log('BPA_RELEASE_RESULT '+JSON.stringify({files:[],readOnly:true,failed:true}));process.exitCode=1;});`);
  if (!Array.isArray(stored.files) || stored.files.length !== 2 || new Set(stored.files.map(row => row.path)).size !== 2) throw Error('PRIVATE_METADATA_READ_PROOF_REQUIRED');
  const rows = new Array(policy.all.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const index = next++;
      if (index >= policy.all.length) return;
      const asset = policy.all[index];
      let observation;
      try {
        const response = await fetch(origin + '/' + asset.path.slice(7), {headers: {'cache-control': 'no-cache'}, signal: AbortSignal.timeout(20000)});
        const body = Buffer.from(await response.arrayBuffer());
        observation = {status: response.status, bodyBytes: body.length, actualSha256: hash(body)};
      } catch {
        observation = {status: null, bodyBytes: null, actualSha256: null, error: 'ASSET_GET_FAILED'};
      }
      const remoteFile = stored.files.find(row => row.path === asset.path);
      rows[index] = {...asset, http: observation, ...(remoteFile ? {storedFile: remoteFile} : {}), ...checkAssetObservation(asset, observation, remoteFile)};
    }
  }
  await Promise.all(Array.from({length: 4}, worker));
  const leaves = {purchasing: '/api/purchase-requests', warehouse: '/api/warehouses?section=stock', payroll: '/api/payroll'};
  const observe = location => fetch(origin + location, {cache: 'no-store', signal: AbortSignal.timeout(20000)});
  const [health, auth, standards, features] = await Promise.all([
    observe('/healthz'),
    observe('/api/auth/me'),
    observe('/api/injection-weight-standards'),
    Promise.all(Object.entries(leaves).map(async ([key, location]) => [key, (await observe(location)).status])),
  ]);
  const anonymousFeatures = Object.fromEntries(features), failures = rows.filter(row => !row.matches);
  return {
    checked: rows.length,
    publicHttpFiles: policy.publicAssets.length,
    privatePackageMetadata: policy.privateMetadata.length,
    files: rows,
    failures,
    health: health.status,
    unauthenticated: auth.status,
    anonymousInjectionWeights: standards.status,
    anonymousFeatures,
    verified: failures.length === 0 && health.status === 200 && auth.status === 401 && standards.status === 401 && Object.values(anonymousFeatures).every(status => status === 401),
  };
}
