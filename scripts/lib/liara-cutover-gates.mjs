export function requireCutoverAcceptance(proof,now=Date.now()){
 for(const key of ['copyApiAccepted','copyUiAccepted','copyRestartAccepted','encryptedOffDiskRestoreAccepted','offInstanceLocalCopyAccepted','directSmsAccepted','sourceFrozen','sourceStableAfterDrain'])if(proof?.[key]!==true)throw Error('Cutover acceptance missing: '+key);
 const frozen=Date.parse(proof.sourceFrozenAt),age=now-frozen;
 if(!Number.isFinite(frozen)||age<0||age>30*60*1000)throw Error('A fresh frozen source snapshot is required');
 return frozen;
}
export function requireFinalSnapshot(verified,frozen,now=Date.now()){
 const at=Date.parse(verified?.at);
 if(verified?.readOnly!==true||verified?.missingReferences!==0||!(verified?.tablesVerified>0)||!(verified?.rowsVerified>=0)||!(verified?.objectsVerified>=0)||!Number.isFinite(at)||at<frozen||at>now)throw Error('Final frozen snapshot verification required');
}
