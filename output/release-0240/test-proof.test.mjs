import test from'node:test';import assert from'node:assert/strict';import{tapCounts,assertTapResult}from'./test-proof.mjs';
const good='# tests 2\n# suites 0\n# pass 2\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n';
test('complete raw TAP matches actual process result',()=>assertTapResult(good,{exit:0,tests:2,pass:2,fail:0,cancelled:0,skipped:0,todo:0}));
test('fabricated success summary cannot mask raw failure or cancellation',()=>{assert.throws(()=>assertTapResult(good.replace('# fail 0','# fail 1'),{exit:0,tests:2,pass:2,fail:0,cancelled:0,skipped:0,todo:0}));assert.throws(()=>assertTapResult(good.replace('# cancelled 0','# cancelled 1'),{exit:0,tests:2,pass:2,fail:0,cancelled:0,skipped:0,todo:0}));});
test('missing footer and nonzero process exit are refused',()=>{assert.throws(()=>tapCounts('# tests 2'));assert.throws(()=>assertTapResult(good,{exit:1,tests:2,pass:2,fail:0,cancelled:0,skipped:0,todo:0}));});
