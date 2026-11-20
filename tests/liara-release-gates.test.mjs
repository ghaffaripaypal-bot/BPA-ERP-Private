import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
test('ordinary publication refuses an unfinished migration and seeded artifacts before contacting Liara',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-release-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await fs.mkdir(path.join(root,'scripts/lib'),{recursive:true});await fs.mkdir(path.join(root,'deployment'));await fs.mkdir(path.join(root,'output/liara-migration'),{recursive:true});
 for(const file of ['publish-liara-release.mjs','lib/liara-safe-preflight.mjs','lib/liara-api.mjs','lib/liara-publication-safety.mjs','lib/liara-maintenance-command.mjs','lib/liara-release-backup.mjs','lib/liara-release-exec.mjs','lib/liara-release-intent.mjs','lib/liara-release-recovery.mjs','lib/liara-api-v1-release.mjs'])await fs.copyFile(new URL('../scripts/'+file,import.meta.url),path.join(root,'scripts',file));
 await fs.mkdir(path.join(root,'deployment/node-host'),{recursive:true});
 await fs.copyFile(new URL('../deployment/node-host/release-migrations.mjs',import.meta.url),path.join(root,'deployment/node-host/release-migrations.mjs'));
 const target={platform:'liara',app:'bpa-erp-copy-20261015',origin:'https://erp.evotecmed.com',cutoverAccepted:false};
 const run=()=>spawnSync(process.execPath,[path.join(root,'scripts/publish-liara-release.mjs')],{encoding:'utf8',timeout:30000,env:{...process.env,LIARA_API_TOKEN:'synthetic-no-network-token'},windowsHide:true});
 await fs.writeFile(path.join(root,'deployment/active-platform.json'),JSON.stringify(target));let r=run();assert.notEqual(r.status,0);assert.match(r.stderr,/Accepted Liara production required/);
 target.cutoverAccepted=true;await fs.writeFile(path.join(root,'deployment/active-platform.json'),JSON.stringify(target));await fs.writeFile(path.join(root,'output/liara-migration/code-release.json'),JSON.stringify({app:target.app,stage:'deploy-release-123',containsSeed:true}));r=run();assert.notEqual(r.status,0);assert.match(r.stderr,/Reviewed code-only artifact required/);
 await fs.writeFile(path.join(root,'output/liara-migration/code-release.json'),JSON.stringify({app:target.app,stage:'deploy-release-123',containsSeed:false}));await fs.mkdir(path.join(root,'output/liara-migration/deploy-release-123/seed'),{recursive:true});r=run();assert.notEqual(r.status,0);assert.match(r.stderr,/must never contain factory seed/);
});
