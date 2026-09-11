import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
const target = pathToFileURL('C:/Users/milad/Documents/BPA ERP Main/node_modules/.pnpm/typescript@5.9.3/node_modules/typescript/lib/typescript.js').href;
registerHooks({resolve(specifier,context,nextResolve){return specifier === 'typescript' ? {url:target,shortCircuit:true} : nextResolve(specifier,context);}});
