import webpush from 'web-push';
export function createPushHandler({db,applicationJobs,config}){
 const {publicKey,privateKey,subject}=config;
 // Fail locally on invalid configuration; never put private details in logs.
 if(!/^[\w-]{87}$/.test(publicKey||'')||!/^[\w-]{43}$/.test(privateKey||'')||!(/mailto:[^\s@]+@[^\s@]+$/.test(subject||'')||subject==='https://erp.evotecmed.com'))throw Error('PUSH_CONFIG_INVALID');
 const send=(subscription,payload,options)=>webpush.sendNotification(subscription,payload,{...options,vapidDetails:{subject,publicKey,privateKey}});
 return()=>applicationJobs.runPushCycle(db,send);
}
