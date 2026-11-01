import {readFileSync,writeFileSync} from 'node:fs';
const file=new URL('../worker-staging-configuration.d.ts',import.meta.url);
const exports='export { StagingEnv, HTMLRewriter, Request, Response, Headers, ExecutionContext };';
const source=readFileSync(file,'utf8');
// Keep generated Worker runtime classes separate from the browser DOM types.
if(!source.startsWith(exports))writeFileSync(file,exports+'\n'+source);
