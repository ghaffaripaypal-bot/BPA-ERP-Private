import {getRuntimeD1} from '../../../db/runtime-schema';
import {requireSessionUser,requireRolePermission} from '../../../db/auth';
import {normalizeSelectSearch} from '../../lib/select-search.mjs';
export async function GET(request:Request){try{
 const user=await requireSessionUser(request);
 if(new URL(request.url).searchParams.get('context')!=='goods')await requireRolePermission(user,'purchase','view');
 const params=new URL(request.url).searchParams,q=normalizeSelectSearch(params.get('q')||'');
 if(q.length>120)return Response.json({error:'عبارت جستجو طولانی است.'},{status:400});
 let after='';if(params.get('cursor')){try{const c=JSON.parse(params.get('cursor')!);if(!Array.isArray(c)||c.length!==2||c[0]!==q||typeof c[1]!=='string'||c[1].length>300)throw Error();after=c[1];}catch{return Response.json({error:'صفحه جستجو معتبر نیست.'},{status:400});}}
 if(q.length<2)return Response.json({items:[],nextCursor:null},{headers:{'Cache-Control':'private, no-store'}});
 const size=Math.min(50,Math.max(1,Number.parseInt(params.get('pageSize')||'20',10)||20));
 const rows=await getRuntimeD1().prepare('SELECT id,code,name,base_unit AS baseUnit FROM inventory_catalog WHERE is_active=1 ORDER BY code,id').all<{id:string;code:string;name:string;baseUnit:string}>();
 // Normalize identically to existing selectors. Only master metadata is projected, never balances or BOM.
 const matches=rows.results.filter(row=>normalizeSelectSearch(`${row.code} ${row.name}`).includes(q));
 const start=after?matches.findIndex(row=>row.id===after)+1:0;
 if(after&&start===0)return Response.json({error:'نتیجه جستجو تغییر کرده است؛ جستجو را تازه کنید.'},{status:409});
 const items=matches.slice(start,start+size),last=items.at(-1);
 return Response.json({items,nextCursor:start+size<matches.length&&last?JSON.stringify([q,last.id]):null},{headers:{'Cache-Control':'private, no-store'}});
}catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});const m=error instanceof Error?error.message:'';return Response.json({error:m==='AUTH_REQUIRED'?'ابتدا وارد سامانه شوید.':m==='ROLE_PERMISSION_DENIED'?'مجوز مشاهده خرید ندارید.':'جستجوی کالا انجام نشد.'},{status:m==='AUTH_REQUIRED'?401:m==='ROLE_PERMISSION_DENIED'?403:500});}}
