// This check is deliberately before any maintenance flag, restart or deployment.
// A count below the daily cap is only a conservative preflight, never an admission guarantee.
export function assertSafePublication({project,maxDaily,releases,now=new Date(),publicationMode='online'}){
 if(publicationMode!=='online')throw Error('MAINTENANCE_NOT_AUTHORIZED');
 if(project?.status!=='ACTIVE'||project.scale!==1||project.zeroDowntime!==true)throw Error('ONLINE_PUBLICATION_UNAVAILABLE');
 if(!Number.isSafeInteger(maxDaily)||maxDaily<1||!Array.isArray(releases))throw Error('QUOTA_UNKNOWN');
 const day=now.toISOString().slice(0,10);let used=0;for(const release of releases){const raw=release.createdAt||release.created_at;if(typeof raw!=='string'||!Number.isFinite(Date.parse(raw)))throw Error('QUOTA_UNKNOWN');if(new Date(raw).toISOString().slice(0,10)===day)used++;}
 if(used>=maxDaily)throw Error('QUOTA_EXHAUSTED');return{safe:true,used,limit:maxDaily,admissionGuaranteed:false};
}

// Each exception is deliberately tied to an explicit release authorized by the owner.
// Release98 short maintenance was authorized after its prepared commit was reviewed.
// It does not edit the standing online-only policy or authorize later versions.
const authorizedOneOffVersions=Object.freeze(['0.22.97','0.22.98']);
export function maintenanceAuthorization(argv){
 if(!Array.isArray(argv)||argv.length>1)throw Error('MAINTENANCE_AUTHORIZATION_INVALID');
 if(argv.length===0)return null;
 const version=argv[0].startsWith('--authorized-maintenance-version=')?argv[0].slice('--authorized-maintenance-version='.length):'';
 if(!authorizedOneOffVersions.includes(version))throw Error('MAINTENANCE_AUTHORIZATION_INVALID');
 return version;
}
export function assertMaintenancePublisherAllowed(active,{authorizedMaintenanceVersion,artifactVersion}={}){
 if(authorizedMaintenanceVersion!==undefined){
  if(!authorizedOneOffVersions.includes(authorizedMaintenanceVersion)||artifactVersion!==authorizedMaintenanceVersion)throw Error('MAINTENANCE_AUTHORIZATION_VERSION_MISMATCH');
  return;
 }
 if(active?.publicationPolicy==='online-only')throw Error('ONLINE_ONLY_PUBLICATION_REQUIRED: maintenance publisher is disabled; production has not been changed');
}
export function assertMaintenanceQuota({project,maxDaily,releases,now=new Date()}){
 if(project?.status!=='ACTIVE'||project.scale!==1)throw Error('MAINTENANCE_PROJECT_UNAVAILABLE');
 if(!Number.isSafeInteger(maxDaily)||maxDaily<1||!Array.isArray(releases)||!releases.length)throw Error('QUOTA_UNKNOWN');
 const day=now.toISOString().slice(0,10);let used=0,older=false,previous=Infinity;
 for(const release of releases){
  const raw=release.createdAt||release.created_at,time=Date.parse(raw);
  if(typeof raw!=='string'||!Number.isFinite(time)||time>previous||time>now.getTime())throw Error('QUOTA_UNKNOWN');
  previous=time;const date=new Date(time).toISOString().slice(0,10);
  if(date===day)used++;else if(date<day)older=true;
 }
 if(used>=maxDaily)throw Error('QUOTA_EXHAUSTED');
 // A newest-first page reaching a prior UTC day contains today's complete count.
 // Failed unrecorded attempts and provider reset rules remain outside this proof.
 if(!older)throw Error('QUOTA_UNKNOWN');
 return {safe:true,used,limit:maxDaily,admissionGuaranteed:false};
}

// Both the candidate and a code-only return to the frozen old artifact need a
// deployment slot. This is an observation, never a provider reservation.
export function assertRollbackCapacity(quota){
 if(quota?.safe!==true||!Number.isSafeInteger(quota.used)||quota.used<0||!Number.isSafeInteger(quota.limit)||quota.limit<1||quota.used>quota.limit)throw Error('QUOTA_UNKNOWN');
 const available=quota.limit-quota.used;
 if(available<2)throw Error('ROLLBACK_CAPACITY_UNAVAILABLE');
 return {...quota,available,requiredDeployments:2,admissionGuaranteed:false};
}
