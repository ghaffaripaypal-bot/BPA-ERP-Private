import {readFileSync} from 'node:fs';
import ts from 'typescript';

// Use the production SQL while keeping the adapter and audit observations local to each fixture.
const source=readFileSync(new URL('../../db/audit.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const bindings={};
new Function('require','exports',compiled)(()=>({}),bindings);
export const prepareAudit=bindings.prepareAudit;
