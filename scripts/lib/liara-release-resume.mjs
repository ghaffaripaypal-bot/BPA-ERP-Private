import {backupScript} from './liara-release-backup.mjs';
import {verifyIntentScript,finalizeIntentScript,validateBackup} from './liara-release-intent.mjs';
import {verifyWithRetries} from './liara-release-exec.mjs';

export async function resumePreparedRelease({intent,remote,assertMaintenance,enable,saveProof=async()=>{},log=()=>{},pause=()=>new Promise(r=>setTimeout(r,2000))}){
 // Validate argument before any connected operations.
 const verification=verifyIntentScript(intent);
 await assertMaintenance();
 await verifyWithRetries({remote,script:verification,log,pause});
 await assertMaintenance();
 const backup=await remote(backupScript);
 try{validateBackup(backup);}catch{throw Error('Fresh verified resume backup required; maintenance retained');}
 await saveProof({intent,backup});
 await assertMaintenance();
 const result=await remote(finalizeIntentScript(intent,{resumeBackup:backup}));
 if(result.verified!==true||result.intent!==intent||result.backup!==backup.key)throw Error('Release migrations and independent receipt not confirmed; maintenance retained');
 await assertMaintenance();
 await enable(result);
 return result;
}
