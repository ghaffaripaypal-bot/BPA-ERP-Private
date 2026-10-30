import test from 'node:test';
import assert from 'node:assert/strict';
import {preserveShellStyleOrder,shellCssOrder} from '../build/prerendered-shell.mjs';

const owners=shellCssOrder.map((source,index)=>({file:`chunks/opaque${index}.js`,sources:[source]}));
const manifest=Object.fromEntries(owners.map((owner,index)=>[String(index),{file:owner.file,css:[`_next/static/css/opaque${index}.css`]}]));
const link=index=>`<link data-preserve="${index}" rel="stylesheet" href="/_next/static/css/opaque${index}.css"/>`;
test('source ownership restores the original cascade without dropping or moving an unknown stylesheet',()=>{
 const unknown='<link rel="stylesheet" href="/unknown-vendor.css"/>',html=`<head>${link(0)}${unknown}${link(2)}${link(3)}${link(1)}</head>`;
 const result=preserveShellStyleOrder(html,manifest,{owners});
 assert.equal(result,`<head>${link(0)}${unknown}${link(1)}${link(2)}${link(3)}</head>`);
 assert.equal(preserveShellStyleOrder(result,manifest,{owners}),result);
});
test('missing or ambiguous ownership fails the build instead of guessing an emitted filename',()=>{
 const html=shellCssOrder.map((_,index)=>link(index)).join('');
 assert.throws(()=>preserveShellStyleOrder(html,manifest,{owners:owners.slice(1)}),/SOURCE_OWNER_MISSING/);
 assert.throws(()=>preserveShellStyleOrder(html,manifest,{owners:[...owners,{file:owners[0].file,sources:[shellCssOrder[1]]}]}),/AMBIGUOUS_OWNER/);
 assert.throws(()=>preserveShellStyleOrder(html,manifest,{owners:[{file:owners[0].file,sources:shellCssOrder}]}),/MERGED_ACROSS_PRECEDENCE/);
 assert.throws(()=>preserveShellStyleOrder(link(0),manifest,{owners}),/SOURCE_LINK_MISSING/);
});
