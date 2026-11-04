import {env} from 'cloudflare:workers';
import {getD1} from '../../../db';
import {requireSessionUser} from '../../../db/auth';
import {appearanceTheme,backgroundImageType,MAX_BACKGROUND_BYTES} from '../../lib/appearance.mjs';

async function preferences(userId:string) {
  return await getD1().prepare('SELECT theme,background_key as backgroundKey FROM user_appearance_preferences WHERE user_id=?').bind(userId).first<{theme:string;backgroundKey:string}>() || {theme:'light',backgroundKey:''};
}
function failure(error:unknown) {
  const code=error instanceof Error?error.message:'';
  return Response.json({error:code==='AUTH_REQUIRED'?'ابتدا وارد سامانه شوید.':code==='PIN_CHANGE_REQUIRED'?'ابتدا رمز ورود خود را تغییر دهید.':code==='THEME_INVALID'?'حالت نمایش معتبر نیست.':code==='BACKGROUND_INVALID'?'عکس PNG، JPG یا WebP معتبر و حداکثر ۲ مگابایت انتخاب کنید.':'ذخیره یا دریافت تنظیمات ظاهر انجام نشد.'},{status:code==='AUTH_REQUIRED'?401:code==='PIN_CHANGE_REQUIRED'?403:code==='THEME_INVALID'||code==='BACKGROUND_INVALID'?400:500});
}
export async function GET(request:Request) {
  try {const user=await requireSessionUser(request);return Response.json({preferences:await preferences(user.id)},{headers:{'Cache-Control':'private, no-store'}});}catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(error);}
}
export async function PATCH(request:Request) {
  try {
    const user=await requireSessionUser(request),payload=await request.json() as Record<string,unknown>;
    const theme=appearanceTheme(payload.theme);
    await getD1().prepare(`INSERT INTO user_appearance_preferences(user_id,theme) VALUES(?,?)
      ON CONFLICT(user_id) DO UPDATE SET theme=excluded.theme,background_key=CASE WHEN ?=1 THEN '' ELSE background_key END,updated_at=CURRENT_TIMESTAMP`).bind(user.id,theme,payload.removeBackground===true?1:0).run();
    return Response.json({preferences:await preferences(user.id)});
  }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(error);}
}
export async function POST(request:Request) {
  try {
    const user=await requireSessionUser(request);
    const declared=Number(request.headers.get('content-length')||0);
    if(declared>MAX_BACKGROUND_BYTES)return Response.json({error:'حجم عکس حداکثر ۲ مگابایت باشد.'},{status:413});
    if(!request.body)throw new Error('BACKGROUND_INVALID');
    // Bound streaming reads too: Content-Length is optional and untrusted.
    const reader=request.body.getReader(),chunks:Uint8Array[]=[];let total=0;
    while(true){const next=await reader.read();if(next.done)break;total+=next.value.byteLength;if(total>MAX_BACKGROUND_BYTES){await reader.cancel();return Response.json({error:'حجم عکس حداکثر ۲ مگابایت باشد.'},{status:413});}chunks.push(next.value);}
    const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    const type=backgroundImageType(bytes),extension=type==='image/jpeg'?'jpg':type.split('/')[1];
    const files=(env as unknown as {BPA_FILES?:R2Bucket}).BPA_FILES;
    if(!files)return Response.json({error:'فضای نگهداری عکس فعال نیست.'},{status:503});
    const key=`backgrounds/${user.id}/${crypto.randomUUID()}.${extension}`;
    await files.put(key,bytes,{httpMetadata:{contentType:type},customMetadata:{kind:'background',ownerUserId:user.id}});
    await getD1().prepare(`INSERT INTO user_appearance_preferences(user_id,background_key) VALUES(?,?)
      ON CONFLICT(user_id) DO UPDATE SET background_key=excluded.background_key,updated_at=CURRENT_TIMESTAMP`).bind(user.id,key).run();
    return Response.json({preferences:await preferences(user.id)},{status:201});
  }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(error);}
}
