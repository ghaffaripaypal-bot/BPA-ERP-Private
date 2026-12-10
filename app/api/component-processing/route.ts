import {clipWashBatches,washClipModule} from '../../lib/assembly-module-wash.mjs';
import {getRuntimeD1} from '../../../db/runtime-schema';
import {requireSessionUser,hasRolePermission,isSystemOwner,requireRolePermission} from '../../../db/auth';
import {readProcessingBatch,recordProcessing} from '../../lib/component-processing-ledger.mjs';
import {injectionClipByCode,matchesInjectionClip} from '../../lib/injection-clip-identities.mjs';
import {processingRule,processingRules,processingRuleVersion,processingSource} from '../../lib/component-processing.mjs';
const actor=(u:{id:string})=>['usr-milad-zamani','usr-yazdan','usr-azizi'].includes(u.id);
function failure(e:unknown){const message=e instanceof Error?e.message:'عملیات انجام نشد.';return Response.json({error:message},{status:message==='AUTH_REQUIRED'?401:/دسترسی|PERMISSION/.test(message)?403:409});}
export async function GET(request:Request){try{
 const user=await requireSessionUser(request);
 if(!isSystemOwner(user)&&!await hasRolePermission(user,'module','view')&&!await hasRolePermission(user,'transfer','approve'))throw Error('دسترسی مشاهدهٔ عملیات قطعات ندارید.');
 const db=getRuntimeD1(),id=new URL(request.url).searchParams.get('id');
 if(id)return Response.json({state:await readProcessingBatch(db,id)});
 const rows=(await db.prepare(`SELECT q.id,q.release_no AS releaseNo,q.item_name AS itemName,q.quantity,q.unit,q.lot_number AS lotNumber,q.status,q.source_type AS sourceType
 FROM quality_releases q JOIN warehouses w ON w.id=q.target_warehouse_id CROSS JOIN component_processing_policy p
 WHERE p.id=1 AND w.code='WH-CLEAN' AND datetime(q.created_at)>=datetime(p.activated_at) AND q.status IN ('pending_qc','qc_approved','qc_rejected','rejected','quarantine','quarantined','hold')
 ORDER BY q.created_at DESC,q.id DESC LIMIT 250`).all()).results;
 const catalog=(await db.prepare('SELECT id,code,name,base_unit AS unit FROM inventory_catalog WHERE is_active=1').all<{id:string;code:string;name:string;unit:string}>()).results;
 const moduleWashes=await clipWashBatches(db);
 const moduleWashHistory=await db.prepare("SELECT 1 FROM sqlite_master WHERE name='assembly_module_washes'").first()?(await db.prepare('SELECT source_product,source_module,good,scrap,work_date,reason,actor_name,created_at FROM assembly_module_washes ORDER BY created_at DESC,id DESC LIMIT 50').all()).results:[];
 const rules=processingRules.map(rule=>({...rule,name:catalog.find(c=>c.code.toUpperCase()===rule.code)?.name||rule.code}));
 for(const item of catalog){
  const clip=injectionClipByCode(item.code);
  if(clip&&item.unit==='عدد'&&matchesInjectionClip(clip,item))rules.push({...processingRule(item.code,item.id),name:item.name});
 }
 return Response.json({rows,moduleWashes,moduleWashHistory,rules,version:processingRuleVersion,source:processingSource,canRecord:actor(user)&&(isSystemOwner(user)||await hasRolePermission(user,'module','record'))});
 }catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(e);}}
export async function POST(request:Request){try{
 const user=await requireSessionUser(request);if(!actor(user))throw Error('دسترسی ثبت عملیات قطعات ندارید.');
 if(!isSystemOwner(user))await requireRolePermission(user,'module','record');
 const body=await request.text();if(body.length>20000)throw Error('اطلاعات بیش از حد مجاز است.');
 const input=JSON.parse(body);return Response.json(input.kind==='clip-wash'?await washClipModule(getRuntimeD1(),input,user):await recordProcessing(getRuntimeD1(),input,user));
 }catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(e);}}
