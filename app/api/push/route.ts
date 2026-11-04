import {env} from 'cloudflare:workers';
import {getRuntimeD1} from '../../../db/runtime-schema';
import {requireSessionUser} from '../../../db/auth';
import {hashPushSession,pushSettings,savePushPreferences,saveSubscription,revokeSubscriptions} from '../../../db/push-store.mjs';
import {listPushCandidates} from '../../../db/push';
const headers={'Cache-Control':'private, no-store'};
function publicKey(){const config=env as unknown as Record<string,string>;return config.BPA_PUSH_ENABLED==='1'&&/^[\w-]{87}$/.test(config.BPA_VAPID_PUBLIC_KEY||'')?config.BPA_VAPID_PUBLIC_KEY:'';}
function failure(error:unknown){const code=error instanceof Error?error.message:'';const auth=code==='AUTH_REQUIRED'||code==='PIN_CHANGE_REQUIRED';return Response.json({error:auth?'ابتدا وارد سامانه شوید.':code.includes('PUSH_DEVICE_OWNED')?'این اشتراک به حساب دیگری متصل است؛ اشتراک مرورگر را دوباره بسازید.':code.includes('PUSH_DEVICE_LIMIT')?'حداکثر ۱۰ دستگاه فعال مجاز است.':'تنظیم اعلان ذخیره نشد؛ داده‌های دستگاه را بررسی و دوباره تلاش کنید.'},{status:auth?401:400,headers});}
export async function GET(request:Request){try{const user=await requireSessionUser(request);return Response.json({...await pushSettings(getRuntimeD1(),user.id),publicKey:publicKey(),configured:!!publicKey()},{headers});}catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(e);}}
export async function POST(request:Request){try{
 const user=await requireSessionUser(request);if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403,headers});
 const raw=await request.text();if(raw.length>8192)return Response.json({error:'درخواست بیش از حد بزرگ است.'},{status:413,headers});const p=JSON.parse(raw),db=getRuntimeD1();let currentDeviceId='';
 if(p.action==='subscribe'){if(!publicKey())return Response.json({error:'اعلان پس‌زمینه هنوز توسط مدیر فعال نشده است.'},{status:503,headers});currentDeviceId=await saveSubscription(db,user.id,await hashPushSession(request),p.subscription,p.label,(await listPushCandidates(user.id)).map(n=>n.key));}
 else if(p.action==='preferences')await savePushPreferences(db,user.id,p.preferences);
 else if(p.action==='revoke'){if(p.all!==true&&!p.id)throw Error('PUSH_REVOKE_INVALID');await revokeSubscriptions(db,user.id,{id:String(p.id||''),all:p.all===true});}
 else throw Error('PUSH_ACTION_INVALID');return Response.json({...await pushSettings(db,user.id),configured:!!publicKey(),publicKey:publicKey(),currentDeviceId},{headers});
 }catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(e);}}
