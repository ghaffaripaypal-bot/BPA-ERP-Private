import test from 'node:test';
import assert from 'node:assert/strict';
import {fingerprintGrew,parseFingerprint,serializeFingerprint} from '../app/lib/maintenance-reset-snapshot.mjs';

test('a later insert after the safety backup is treated as growth',()=>{
 const before=[{table:'module_records',total:2,maxRowid:2},{table:'finance_transactions',total:1,maxRowid:7}];
 const same=[{table:'module_records',total:2,maxRowid:2},{table:'finance_transactions',total:1,maxRowid:7}];
 const grew=[{table:'module_records',total:3,maxRowid:3},{table:'finance_transactions',total:1,maxRowid:7}];
 const replaced=[{table:'module_records',total:2,maxRowid:8},{table:'finance_transactions',total:1,maxRowid:7}];
 assert.equal(fingerprintGrew(before,same),false);
 assert.equal(fingerprintGrew(before,grew),true);
 assert.equal(fingerprintGrew(before,replaced),true);
 assert.equal(fingerprintGrew([],same),true);
 assert.deepEqual(parseFingerprint(serializeFingerprint(before)),before);
 assert.deepEqual(parseFingerprint('not-json'),[]);
});
