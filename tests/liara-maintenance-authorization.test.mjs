import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import * as safety from '../scripts/lib/liara-publication-safety.mjs';

test('one-off owner exception authorizes only the exact reviewed version while retaining online policy',()=>{
 const active={publicationPolicy:'online-only'};
 assert.doesNotThrow(()=>safety.assertMaintenancePublisherAllowed(active,{authorizedMaintenanceVersion:'0.22.97',artifactVersion:'0.22.97'}));
 for(const options of [{},{authorizedMaintenanceVersion:'0.22.96',artifactVersion:'0.22.96'},{authorizedMaintenanceVersion:'0.22.97',artifactVersion:'0.22.98'},{authorizedMaintenanceVersion:'0.22.97'}])assert.throws(()=>safety.assertMaintenancePublisherAllowed(active,options),/ONLINE_ONLY_PUBLICATION_REQUIRED|MAINTENANCE_AUTHORIZATION/);
 assert.equal(active.publicationPolicy,'online-only');
});

test('actual publisher rejects invalid and duplicate one-off authorizations before network or credentials',()=>{
 for(const args of [['--authorized-maintenance-version=0.22.96'],['--authorized-maintenance-version=0.22.97','--authorized-maintenance-version=0.22.97']]){
  const result=spawnSync(process.execPath,['scripts/publish-liara-release.mjs',...args],{encoding:'utf8',timeout:10000,windowsHide:true,env:{...process.env,LIARA_API_TOKEN:'unusable-test-token'}});
  assert.notEqual(result.status,0);assert.match(result.stderr,/ONLINE_ONLY_PUBLICATION_REQUIRED|MAINTENANCE_AUTHORIZATION/);
  assert.doesNotMatch(result.stderr,/fetch failed|Liara API|credential|ENOTFOUND/);assert.doesNotMatch(result.stdout,/maintenanceRequested|preparedIntent|exec/);
 }
});

test('maintenance quota rejects incomplete history and full quota before disable',()=>{
 const project={status:'ACTIVE',scale:1,bundlePlanID:'basic'},now=new Date('2026-10-28T05:00:00Z');
 const older={createdAt:'2026-10-27T04:00:00Z'},today={createdAt:'2026-10-28T04:00:00Z'};
 assert.equal(safety.assertMaintenanceQuota({project,maxDaily:20,releases:[today,older],now}).used,1);
 assert.throws(()=>safety.assertMaintenanceQuota({project,maxDaily:20,releases:Array.from({length:20},()=>today),now}),/QUOTA_EXHAUSTED/);
 assert.throws(()=>safety.assertMaintenanceQuota({project,maxDaily:20,releases:[today],now}),/QUOTA_UNKNOWN/);
 assert.throws(()=>safety.assertMaintenanceQuota({project,maxDaily:undefined,releases:[older],now}),/QUOTA_UNKNOWN/);
});


test('explicit98 approval matches only98 artifact while standing online-only policy remains',()=>{
 const active={publicationPolicy:'online-only'};
 assert.equal(safety.maintenanceAuthorization(['--authorized-maintenance-version=0.22.98']),'0.22.98');
 assert.doesNotThrow(()=>safety.assertMaintenancePublisherAllowed(active,{authorizedMaintenanceVersion:'0.22.98',artifactVersion:'0.22.98'}));
 assert.throws(()=>safety.assertMaintenancePublisherAllowed(active),/ONLINE_ONLY/);
 assert.throws(()=>safety.assertMaintenancePublisherAllowed(active,{authorizedMaintenanceVersion:'0.22.98',artifactVersion:'0.22.99'}),/MISMATCH/);
 assert.throws(()=>safety.maintenanceAuthorization(['--authorized-maintenance-version=0.22.99']),/INVALID/);
});

test('2026-10-28 owner lifts standing online-only condition while quota and backup gates remain',()=>{assert.doesNotThrow(()=>safety.assertMaintenancePublisherAllowed({publicationPolicy:'backup-gated-maintenance'}));assert.throws(()=>safety.assertMaintenancePublisherAllowed({publicationPolicy:'online-only'}),/ONLINE_ONLY/);assert.throws(()=>safety.assertMaintenanceQuota({project:{status:'ACTIVE',scale:1},maxDaily:20,releases:[]}),/QUOTA_UNKNOWN/);});
