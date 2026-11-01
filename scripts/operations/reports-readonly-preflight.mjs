/** PREPARED ONLY. This is the next, separate readonly preflight cohort.
 * --run requires NEW explicit release/live approval; prior release authorization
 * never applies. Default execution does not load credentials or contact a host.
 * Fixed metadata names, immutable bindings and authenticated collection are
 * enforced by the shared gate. No proof/origin/database/path override exists.
 * A future full AC operator must be generated as a NEW approved cohort, import
 * runFreshHostPreflight from the tracked helper, and pass its fixed NEW evidence
 * directory before any session/browser access. Its outer catch must serialize
 * ReadOnlyPreflightError.toJSON() exactly as below; never copy the historical
 * generic catch. This prepared entry performs host preflight only, no browser AC.
 */
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runFreshHostPreflight,ReadOnlyPreflightError} from '../lib/reports-readonly-preflight.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const args=process.argv.slice(2);
if(args.length===0){
 console.log(JSON.stringify({mode:'OFFLINE',credentialsRead:false,networkCalls:0,readyForAuthorizedRun:false}));
}else if(args.length!==1||args[0]!=='--run'){
 console.error(JSON.stringify({code:'INVALID_PREFLIGHT_ARGUMENTS'}));process.exitCode=2;
}else{
 try{
  const proof=await runFreshHostPreflight({evidenceDirectory:path.join(root,'output','reports-readonly-preflight-next'),repositoryRoot:root});
  console.log(JSON.stringify({status:'READONLY_HOST_PREFLIGHT_PASSED',validated:proof.validated===true}));
 }catch(error){
  // Raw causes/messages/stacks and any provider response never cross this caller.
  console.error(JSON.stringify(error instanceof ReadOnlyPreflightError?error.toJSON():{code:'READONLY_PREFLIGHT_UNAVAILABLE',stage:'caller',reason:'operation-failed'}));
  process.exitCode=2;
 }
}
