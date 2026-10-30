import fs from 'node:fs';
import path from 'node:path';
import {spawnSync,execFileSync} from 'node:child_process';
const root=process.cwd(),out=path.join(root,'output/reports-apk4');
const files=fs.readdirSync(path.join(root,'tests')).filter(x=>x.endsWith('.test.mjs')&&!x.endsWith('.browser.test.mjs')).sort();
const started=new Date().toISOString(),sourceCommit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const log=fs.openSync(path.join(out,'final-unit.log'),'w');
const result=spawnSync(process.execPath,['--test','--test-concurrency=2','--test-reporter=tap',...files.map(x=>'tests/'+x)],{cwd:root,stdio:['ignore',log,log],windowsHide:true});
fs.closeSync(log);
const text=fs.readFileSync(path.join(out,'final-unit.log'),'utf8');
const count=name=>Number(text.match(new RegExp('^# '+name+' (\\d+)$','m'))?.[1]||0);
const proof={sourceCommit,started,finished:new Date().toISOString(),command:'node --test --test-concurrency=2 --test-reporter=tap '+files.map(x=>'tests/'+x).join(' '),files:files.length,exit:result.status,signal:result.signal,error:result.error?.message||null,tests:count('tests'),pass:count('pass'),fail:count('fail'),cancelled:count('cancelled'),skipped:count('skipped'),todo:count('todo'),skipDetails:text.split(/\r?\n/).filter(line=>/# SKIP/.test(line))};
fs.writeFileSync(path.join(out,'final-unit-summary.json'),JSON.stringify(proof,null,2));
console.log(JSON.stringify(proof,null,2));process.exit(result.status??1);

