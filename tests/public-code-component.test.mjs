import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url),exports={};
const code=ts.transpileModule(readFileSync(new URL('../app/lib/public-code-component.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
new Function('require','exports',code)(require,exports);
const {createPublicCodeComponent}=exports;

test('public code resolves before first protected render and keeps the same actual child type across parent updates',async()=>{
 let resolve,calls=0;const load=new Promise(done=>{resolve=done;});
 const Actual=()=>null,Component=createPublicCodeComponent(()=>{calls++;return load;});
 const preload=Component.preload();
 let suspended;try{Component({value:'first'});}catch(reason){suspended=reason;}
 assert.strictEqual(suspended,preload);
 resolve({default:Actual});await preload;
 let first,second;
 assert.doesNotThrow(()=>{first=Component({value:'first'});second=Component({value:'after-clock-update'});});
 assert.strictEqual(first.type,Actual);assert.strictEqual(second.type,Actual);
 assert.equal(first.props.value,'first');assert.equal(second.props.value,'after-clock-update');assert.equal(calls,1);
});

test('a failed public code load remains an error instead of manufacturing a ready component',async()=>{
 const error=Error('PUBLIC_CODE_FAILED'),Component=createPublicCodeComponent(()=>Promise.reject(error));
 await assert.rejects(Component.preload(),error);
 assert.throws(()=>Component({}),candidate=>candidate===error);
});

test('a malformed executable module fails instead of suspending forever on a fulfilled promise',async()=>{
 const Component=createPublicCodeComponent(()=>Promise.resolve({default:undefined}));
 await assert.rejects(Component.preload(),/PUBLIC_COMPONENT_INVALID/);
 assert.throws(()=>Component({}),/PUBLIC_COMPONENT_INVALID/);
});
