// This check is deliberately before any maintenance flag, restart or deployment.
// A count below the daily cap is only a conservative preflight, never an admission guarantee.
export function assertSafePublication({project,maxDaily,releases,now=new Date(),publicationMode='online'}){
 if(publicationMode!=='online')throw Error('MAINTENANCE_NOT_AUTHORIZED');
 if(project?.status!=='ACTIVE'||project.scale!==1||project.zeroDowntime!==true)throw Error('ONLINE_PUBLICATION_UNAVAILABLE');
 if(!Number.isSafeInteger(maxDaily)||maxDaily<1||!Array.isArray(releases))throw Error('QUOTA_UNKNOWN');
 const day=now.toISOString().slice(0,10);let used=0;for(const release of releases){const raw=release.createdAt||release.created_at;if(typeof raw!=='string'||!Number.isFinite(Date.parse(raw)))throw Error('QUOTA_UNKNOWN');if(new Date(raw).toISOString().slice(0,10)===day)used++;}
 if(used>=maxDaily)throw Error('QUOTA_EXHAUSTED');return{safe:true,used,limit:maxDaily,admissionGuaranteed:false};
}

export function assertMaintenancePublisherAllowed(active){if(active?.publicationPolicy==='online-only')throw Error('ONLINE_ONLY_PUBLICATION_REQUIRED: maintenance publisher is disabled; production has not been changed');}
