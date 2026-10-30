import test from 'node:test';import assert from 'node:assert/strict';
import {bindTerminal} from './provider-binding.mjs';
const input={baselineIds:['old'],startedAt:'2026-10-30T01:00:00Z',message:'exact frozen context intent',releases:[{_id:'old',type:'DEPLOY',state:'READY'},{_id:'new',type:'DEPLOY',state:'READY',createdAt:'2026-10-30T01:01:00Z',message:'exact frozen context intent'}]};
test('uniquely bound terminal deploy',()=>assert.equal(bindTerminal(input)._id,'new'));
for(const [name,change]of Object.entries({pending:r=>r[1].state='BUILDING',wrongMessage:r=>r[1].message='other',backdated:r=>r[1].createdAt='2026-10-29T01:00:00Z',duplicate:r=>r.push({...r[1],_id:'new2'}),unrelated:r=>r.push({_id:'other',type:'RESTART',state:'READY',createdAt:'2026-10-30T01:01:00Z'})}))test('refuse '+name,()=>{const x=structuredClone(input);change(x.releases);assert.throws(()=>bindTerminal(x),/PROVIDER/)});
test('CLI ambiguity stays blocked until late terminal provider evidence',()=>{const x=structuredClone(input);x.releases[1].state='DEPLOYING';assert.throws(()=>bindTerminal(x));x.releases[1].state='FAILED';assert.equal(bindTerminal(x).state,'FAILED')});
