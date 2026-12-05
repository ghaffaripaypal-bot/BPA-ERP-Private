import {getRuntimeD1} from '../../../db/runtime-schema';
import {hasRolePermission,requireRolePermission,requireSessionUser} from '../../../db/auth';
import {readAssemblyOperationalDefinitionTree} from '../../lib/assembly-flow.mjs';
import {eligibleAssemblyModules} from '../../lib/assembly-module-eligibility.mjs';
import {readModuleDefinitions} from '../../lib/assembly-module-store.mjs';

const productsSql=`SELECT id,code,name,family,variant FROM products WHERE is_active=1`;
type Product={id:string;code:string;name:string;family:string;variant:string};
type BomRevision={id:string;name:string;revisionNo:number};
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}});

async function activeBom(db:D1Database,productId:string,canView:boolean){
 if(!canView)return {state:'restricted',revision:null,lines:[]};
 const {results}=await db.prepare(`SELECT id,bom_name AS name,revision_no AS revisionNo FROM bom_revisions
  WHERE product_id=? AND status='active' ORDER BY revision_no DESC,id LIMIT 2`).bind(productId).all<BomRevision>();
 if(results.length!==1)return {state:results.length?'ambiguous':'missing',revision:null,lines:[]};
 const revision=results[0];
 const {results:lines}=await db.prepare(`SELECT l.id,l.section,l.item_name AS name,l.item_code AS code,
  l.catalog_item_id AS catalogItemId,l.quantity,l.unit,CASE WHEN c.id IS NULL THEN 0 ELSE 1 END AS linked
  FROM bom_lines l LEFT JOIN inventory_catalog c ON c.id=l.catalog_item_id AND c.is_active=1
  WHERE l.bom_revision_id=? ORDER BY l.section,l.item_name,l.id`).bind(revision.id).all();
 return {state:lines.length?'active':'empty',revision,lines};
}

export async function GET(request:Request){
 try{
  const user=await requireSessionUser(request);
  await requireRolePermission(user,'master-definitions','view');
  const db=getRuntimeD1();
  const params=new URL(request.url).searchParams;
  if(!params.has('productId')){
   const {results:products}=await db.prepare(productsSql+' ORDER BY family,code,name,id').all<Product>();
   return json({products});
  }
  const ids=params.getAll('productId'),id=ids[0];
  if(ids.length!==1||!id||id.length>120)return json({error:'شناسهٔ محصول معتبر نیست.'},400);
  const product=await db.prepare(productsSql+' AND id=?').bind(id).first<Product>();
  if(!product)return json({error:'محصول فعال پیدا نشد.'},404);
  const [canViewBom,definition,operational]=await Promise.all([
   hasRolePermission(user,'bom','view'),readModuleDefinitions(db),readAssemblyOperationalDefinitionTree(db,product.name),
  ]);
  const bom=await activeBom(db,product.id,canViewBom);
  const editableModuleIds=eligibleAssemblyModules(definition.modules,product.name).map(module=>module.id);
  return json({product,operational,bom,editableModuleIds,moduleRevisionId:definition.revisionId});
 }catch(error){
  const message=error instanceof Error?error.message:'';
  if(message==='AUTH_REQUIRED')return json({error:'ابتدا وارد سامانه شوید.'},401);
  if(message==='ROLE_PERMISSION_DENIED'||(error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return json({error:'مجوز مشاهدهٔ درخت محصول فعال نیست.'},403);
  return json({error:'دریافت درخت محصول انجام نشد.'},500);
 }
}
