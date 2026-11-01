import {backupScript} from './liara-release-backup.mjs';
import {verifyIntentScript,finalizeIntentScript,validateBackup} from './liara-release-intent.mjs';
import {verifyWithRetries} from './liara-release-exec.mjs';

export async function resumePreparedRelease({intent,version,verifyIndependentBackup,remote,assertMaintenance,enable,saveProof=async()=>{},log=()=>{},pause=()=>new Promise(r=>setTimeout(r,2000))}){
 // Validate argument before any connected operations.
 if(version!==undefined&&version!=='0.25.0')throw Error('FINALIZER_VERSION');
 if(version==='0.25.0'&&typeof verifyIndependentBackup!=='function')throw Error('Independent local resume backup verification required');
 const verification=verifyIntentScript(intent);
 await assertMaintenance();
 await verifyWithRetries({remote,script:verification,log,pause});
 await assertMaintenance();
 const backup=await remote(backupScript);
 try{validateBackup(backup);}catch{throw Error('Fresh verified resume backup required; maintenance retained');}
 const independent=version==='0.25.0'?await verifyIndependentBackup(backup):undefined;
 if(version==='0.25.0'&&(independent?.proof?.independent!==true||independent.proof.restored!==true||independent.proof.backupKey!==backup.key||independent.proof.sha256!==backup.sha256||['tables','rows','objects'].some(k=>independent.proof[k]!==backup[k])))throw Error('Independent matching restored resume backup required; maintenance retained');
 await saveProof({intent,backup,...(independent?{independent}:{})});
 await assertMaintenance();
 const result=await remote(finalizeIntentScript(intent,{resumeBackup:backup,...(version?{version}:{})}));
 if(result.verified!==true||result.intent!==intent||result.backup!==backup.key)throw Error('Release migrations and independent receipt not confirmed; maintenance retained');
 await assertMaintenance();
 await enable(result);
 return result;
}
