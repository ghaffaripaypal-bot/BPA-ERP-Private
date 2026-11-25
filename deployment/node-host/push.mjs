import {createPrivateKey,sign} from 'node:crypto';
import webpush from 'web-push';
export function createPushHandler({db,applicationJobs,config}){
 const {publicKey,privateKey,subject}=config;
 // Fail locally on invalid configuration; never put private details in logs.
 if(!/^[\w-]{87}$/.test(publicKey||'')||!/^[\w-]{43}$/.test(privateKey||'')||!(/mailto:[^\s@]+@[^\s@]+$/.test(subject||'')||subject==='https://erp.evotecmed.com'))throw Error('PUSH_CONFIG_INVALID');
 const send=(subscription,payload,options)=>webpush.sendNotification(subscription,payload,{...options,vapidDetails:{subject,publicKey,privateKey}});
 return()=>applicationJobs.runPushCycle(db,send);
}

const googleTokenEndpoint = 'https://oauth2.googleapis.com/token';
const fcmEndpoint = 'https://fcm.googleapis.com/v1/projects/bpa-erp/messages:send';
const scope = 'https://www.googleapis.com/auth/firebase.messaging';
const jsonBase64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const fail = code => Object.assign(new Error(code), { code });

export function createAndroidPushHandler({ db, applicationJobs, credentials, request = fetch }) {
 let account, privateKey;
 try {
  account = JSON.parse(credentials || '{}');
  if (account.type !== 'service_account' || account.project_id !== 'bpa-erp' ||
      !/^[a-z0-9-]+@bpa-erp\.iam\.gserviceaccount\.com$/.test(account.client_email)) return null;
  privateKey = createPrivateKey(account.private_key);
  if (privateKey.asymmetricKeyType !== 'rsa') return null;
 } catch { return null; }

 let auth;
 async function authorize() {
  const now = Math.floor(Date.now() / 1000);
  if (auth && auth.expiresAt > now + 60) return auth.token;
  const parts = jsonBase64({ alg: 'RS256', typ: 'JWT' }) + '.' + jsonBase64({
   iss: account.client_email, scope, aud: googleTokenEndpoint, iat: now, exp: now + 3600
  });
  const assertion = parts + '.' + sign('RSA-SHA256', Buffer.from(parts), privateKey).toString('base64url');
  const response = await request(googleTokenEndpoint, {
   method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
   body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
  });
  if (!response.ok) throw fail('FCM_AUTH_UNAVAILABLE');
  const result = await response.json();
  if (typeof result.access_token !== 'string' || !Number.isFinite(result.expires_in)) throw fail('FCM_AUTH_UNAVAILABLE');
  auth = { token: result.access_token, expiresAt: now + result.expires_in };
  return auth.token;
 }

 async function send(token, data, ttl) {
  const authorization = await authorize();
  const response = await request(fcmEndpoint, {
   method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
   headers: { Authorization: 'Bearer ' + authorization, 'Content-Type': 'application/json' },
   body: JSON.stringify({ message: { token, data, android: { priority: 'HIGH', ttl: ttl + 's' } } })
  });
  if (response.ok) return;
  const error = await response.json().catch(() => null);
  if (response.status === 404 && error?.error?.details?.some(detail =>
      detail['@type'] === 'type.googleapis.com/google.firebase.fcm.v1.FcmError' && detail.errorCode === 'UNREGISTERED')) {
   throw Object.assign(fail('FCM_UNREGISTERED'), { token });
  }
  if (response.status === 401) auth = undefined;
  if ([400, 403, 404].includes(response.status)) throw fail('FCM_REJECTED');
  throw fail('FCM_RETRY');
 }

 return () => applicationJobs.runNativePushCycle(db, send);
}
