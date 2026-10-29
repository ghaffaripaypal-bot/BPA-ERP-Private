import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
const load=()=>import('../scripts/lib/liara-release-exec.mjs');
test('exec diagnostics helper exists',async()=>{const fs=await import('node:fs/promises');assert.equal(await fs.access(new URL('../scripts/lib/liara-release-exec.mjs',import.meta.url)).then(()=>true,()=>false),true);});
function websocket(event){return class extends EventEmitter{
 static OPEN=1;readyState=1;
 constructor(){super();queueMicrotask(()=>{this.emit('open');queueMicrotask(()=>{if(event==='error')this.emit('error',Error('SECRET URL'));else if(event==='empty')this.emit('close',1006);else this.emit('message',Buffer.from(event));});});}
 send(){}close(){this.readyState=3;this.emit('close',1000);}terminate(){this.close();}
};}
test('actual exec parser distinguishes transport and missing result without exposing raw frames',async()=>{
 const {createReleaseRemote}=await load();
 for(const [event,reason]of [['error','transport'],['empty','missing-result'],['BPA_RELEASE_RESULT {invalid}\n','invalid-result']]){
  const diagnostics=[],remote=createReleaseRemote({WebSocket:websocket(event),token:'SECRET',log:d=>diagnostics.push(d),startDelay:0,timeoutMs:20});
  await assert.rejects(remote('console.log("SECRET")'),e=>e.reason===reason);
  assert.ok(!JSON.stringify(diagnostics).includes('SECRET'));assert.equal(diagnostics.length,1);
 }
});
test('actual exec parser handles a split result marker',async()=>{
 const {createReleaseRemote}=await load();
 const remote=createReleaseRemote({WebSocket:websocket('BPA_RELEASE_RESULT {"matched":true,"reason":"matched"}\n'),token:'SECRET',startDelay:0});
 assert.equal((await remote('anything')).matched,true);
});
test('streaming JSON waits for a complete newline even when a frame ends with a nested closing brace',async()=>{
 const {createReleaseRemote}=await load();
 class SplitSocket extends EventEmitter{
  static OPEN=1;readyState=1;
  constructor(){super();queueMicrotask(()=>{this.emit('message',Buffer.from('BPA_RELEASE_RESULT {"nested":{"ok":true}'));queueMicrotask(()=>this.emit('message',Buffer.from(',"restored":true}\n')));});}
  close(){this.readyState=3;this.emit('close',1000);}terminate(){this.close();}
 }
 const remote=createReleaseRemote({WebSocket:SplitSocket,token:'SECRET',startDelay:0,timeoutMs:100});
 assert.equal((await remote('anything')).restored,true);
});
test('thirty strict verification attempts retain classified safe diagnostics',async()=>{
 const {verifyWithRetries}=await load(),logs=[];let attempts=0;
 await assert.rejects(verifyWithRetries({remote:async()=>{attempts++;return {matched:false,reason:'hash-mismatch',file:'routes.mjs',expected:'a'.repeat(64),actual:'b'.repeat(64),private:'SECRET'};},script:'x',log:d=>logs.push(d),pause:async()=>{}}),/maintenance retained/);
 assert.equal(attempts,30);assert.equal(logs.length,30);assert.equal(logs[0].reason,'hash-mismatch');assert.ok(!JSON.stringify(logs).includes('SECRET'));
});
test('exec output ceiling and timeout return safe reason enums',async()=>{
 const {createReleaseRemote}=await load();
 class IdleSocket extends EventEmitter{static OPEN=1;readyState=1;close(){this.readyState=3;this.emit('close',1000);}terminate(){this.close();}}
 await assert.rejects(createReleaseRemote({WebSocket:IdleSocket,token:'SECRET',timeoutMs:5})('x'),e=>e.reason==='timeout');
 await assert.rejects(createReleaseRemote({WebSocket:websocket('x'.repeat(1024*1024+1)),token:'SECRET',timeoutMs:20})('x'),e=>e.reason==='output-limit');
});
