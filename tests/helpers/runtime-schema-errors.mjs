import {readFileSync} from 'node:fs';
import ts from 'typescript';
const module = {exports:{}};
const code = ts.transpileModule(readFileSync(new URL('../../db/runtime-schema.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
new Function('require','module','exports',code)(()=>({getD1(){throw new Error('Test helper has no database binding');}}),module,module.exports);
export const {RUNTIME_SCHEMA_MISSING,runtimeSchemaErrorMessage}=module.exports;
