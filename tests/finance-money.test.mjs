import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=readFileSync(new URL('../app/api/finance/route.ts',import.meta.url),'utf8');
const segment=source.slice(source.indexOf('const digits ='),source.indexOf('function date('));
const {money}=await import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(segment+'\nexport {money};',{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64'));
test('FIN-01 rejects malformed, fractional, negative and over-cap money with Persian 422',()=>{
 for(const value of ['10000000000001','-500','abc','1234567.89','12345678901234567890','1,23','1 2',true,{},'1e5'])assert.throws(()=>money(value),e=>e.status===422&&/[آ-ی]/.test(e.message),String(value));
});
test('FIN-01 accepts localized grouped digits exactly and keeps opposing zero/opening zero',()=>{
 for(const value of ['۵۰۰٬۰۰۰','٥٠٠,٠٠٠','500000','000500000'])assert.equal(money(value),500000);
 assert.equal(money('10,000,000,000,000'),10000000000000);assert.equal(money(0),0);assert.equal(money(''),0);
});
