import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {digest} from '../scripts/lib/reports-read-safety.mjs';
import * as preflight from '../scripts/lib/reports-readonly-preflight.mjs';

async function withCommittedSource(run){
 const parent=path.resolve(os.tmpdir()),directory=await fs.mkdtemp(path.join(parent,'bpa-source-head-'));
 try{
  const file=path.join(directory,'audited.mjs');await fs.writeFile(file,'export const value=1;\n');
  const git=args=>execFileSync('git',['-c','core.autocrlf=false',...args],{cwd:directory,windowsHide:true,stdio:['ignore','pipe','pipe']});
  git(['init','-q']);git(['add','audited.mjs']);git(['-c','user.name=Offline Test','-c','user.email=offline@example.invalid','commit','-qm','synthetic source']);
  await run({file,committed:git(['show','HEAD:audited.mjs'])});
 }finally{if(path.dirname(directory)===parent&&path.basename(directory).startsWith('bpa-source-head-'))await fs.rm(directory,{recursive:true,force:true});}
}

test('the actual source comparator permits CRLF checkout conversion while retaining exact filesystem SHA',async()=>{
 assert.equal(typeof preflight.assertAuditedSourceBytes,'function');
 await withCommittedSource(async({file,committed})=>{
  const actual=Buffer.from(committed.toString('utf8').replaceAll('\n','\r\n'));await fs.writeFile(file,actual);
  assert.doesNotThrow(()=>preflight.assertAuditedSourceBytes(actual,committed,digest(actual)));
  assert.throws(()=>preflight.assertAuditedSourceBytes(actual,committed,digest(committed)),/AUDITED_SOURCE_CHANGED/);
 });
});

test('a new working-tree BOM with a matching cohort SHA cannot substitute for the actual committed HEAD',async()=>{
 await withCommittedSource(async({file,committed})=>{
  const changed=Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),committed]);await fs.writeFile(file,changed);
  const actual=await fs.readFile(file),freshCohortSha=digest(actual);
  assert.throws(()=>preflight.assertAuditedSourceBytes(actual,committed,freshCohortSha),/AUDITED_SOURCE_CHANGED/);
 });
});
