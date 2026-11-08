import {execFileSync} from 'node:child_process';
// Code-only releases: fresh context, no factory seed, credentials or disk data.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildLiaraApplicationBundles} from './lib/liara-application-bundles.mjs';
import {releaseMigrations} from '../deployment/node-host/release-migrations.mjs';
import {build0250FinalizerModule,verifyRuntime} from './lib/liara-release-intent.mjs';
import {buildApiV1FinalizerModule} from './lib/liara-api-v1-release.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const active=JSON.parse(await fs.readFile(path.join(root,'deployment/active-platform.json'),'utf8'));
if(active.platform!=='liara'||active.origin!=='https://erp.evotecmed.com'||active.app!=='bpa-erp-copy-20261015'||active.cutoverAccepted!==true)throw Error('Accepted Liara production configuration required');
const version=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8')).version;
const stage=path.join(output,'deploy-release-'+Date.now());await fs.mkdir(stage,{recursive:true,mode:0o700});
for(const name of ['start.mjs','server.mjs','http.mjs','avatar.mjs','environment.mjs','sqlite.mjs','files.mjs','barrier.mjs','backup.mjs','scheduler.mjs','cloud-backups.mjs','disk-backups.mjs','drive-backups.mjs','jobs.mjs','push.mjs','push-schema.mjs','release-migrations.mjs','package.json','package-lock.json','Dockerfile'])await fs.copyFile(path.join(root,'deployment/node-host',name),path.join(stage,name));
await fs.mkdir(path.join(stage,'release-migrations'));
// Shared DTO timestamp formatter is also needed by the standalone Node host.
for(const name of ['event-wire-time.mjs','report-time.mjs'])await fs.copyFile(path.join(root,'app/lib',name),path.join(stage,name));
for(const migration of releaseMigrations)await fs.copyFile(path.join(root,'drizzle',migration.source||migration.file),path.join(stage,'release-migrations',migration.file));
await fs.cp(path.join(root,'dist/client'),path.join(stage,'public'),{recursive:true});
await fs.writeFile(path.join(stage,'private-config.json'),JSON.stringify({origin:active.origin,version}),{mode:0o600});
if(['0.25.0','0.25.1','0.25.2','0.26.0','0.27.0','0.28.0','0.29.0','0.30.0','0.31.0','0.40.0','0.40.1','0.40.2','0.40.3','0.40.4','0.40.5','0.40.6','0.40.7','0.40.8','0.40.9','0.40.10','0.40.11','0.40.12','0.40.13','0.40.14','0.40.15','0.40.16'].includes(version))await fs.writeFile(path.join(stage,'release-0250-finalizer.mjs'),build0250FinalizerModule(),{mode:0o600});
if(['0.25.1','0.25.2','0.26.0','0.27.0','0.28.0','0.29.0','0.30.0','0.31.0','0.40.0','0.40.1','0.40.2','0.40.3','0.40.4','0.40.5','0.40.6','0.40.7','0.40.8','0.40.9','0.40.10','0.40.11','0.40.12','0.40.13','0.40.14','0.40.15','0.40.16'].includes(version))await fs.writeFile(path.join(stage,'release-0251-finalizer.mjs'),buildApiV1FinalizerModule(verifyRuntime),{mode:0o600});
await fs.writeFile(path.join(stage,'.liaraignore'),'node_modules\ndata\n.git\n*.zip\n');await fs.writeFile(path.join(stage,'.dockerignore'),'node_modules\ndata\n.git\n*.zip\n');
const bundles=await buildLiaraApplicationBundles({root,stage});
await fs.writeFile(path.join(output,'code-release.json'),JSON.stringify({stage:path.basename(stage),version,commit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim(),containsSeed:false,releaseMigrations:releaseMigrations.map(m=>m.id),origin:active.origin,app:active.app,at:new Date().toISOString()},null,2));
console.log(JSON.stringify({version,containsSeed:false,routes:bundles.routes}));
