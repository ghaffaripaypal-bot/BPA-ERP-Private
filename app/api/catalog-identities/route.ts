import {getRuntimeD1} from "../../../db/runtime-schema";
import {requireSessionUser,requireRolePermission,hasRolePermission,isProductionManager,type AuthUser} from "../../../db/auth";
import {CatalogIdentityError,readCatalogIdentities,saveCatalogIdentity} from '../../lib/catalog-identity.mjs';
import {catalogIdentityEditAllowed,catalogIdentityEditFence,existingWarehouseReadIds,scopedCatalogFence,scopedCatalogIds,warehouseSettingsAllowed} from '../../lib/warehouse-settings.mjs';
import {isFactoryManager} from '../../lib/system-access.mjs';
const manager=(user:AuthUser)=>isProductionManager(user)||user.roleTitle.includes('سرپرست انبارها');
function fail(error:unknown){const message=error instanceof Error?error.message:'';const status=message==='AUTH_REQUIRED'?401:message==='ROLE_PERMISSION_DENIED'?403:error instanceof CatalogIdentityError?error.status:500;return Response.json({error:status===401?'ابتدا وارد سامانه شوید.':status===403?'مجوز مدیریت شناسنامه کالا ندارید.':status===500?'دریافت یا ثبت نگاشت انجام نشد.':message},{status});}
export async function GET(request:Request){try{
 const user=await requireSessionUser(request);await requireRolePermission(user,'warehouse','view');await requireRolePermission(user,'warehouse:catalog','view');
 const global=manager(user)||catalogIdentityEditAllowed(user);
 const canReadAll=global||isFactoryManager(user)||existingWarehouseReadIds(user).length>0;
 if(!canReadAll&&!warehouseSettingsAllowed(user))throw Error('ROLE_PERMISSION_DENIED');
 const d1=getRuntimeD1(), authorizedIds=global?null:await scopedCatalogIds(d1,user);
 const scoped=canReadAll?null:new Set(authorizedIds);
 const catalogId=new URL(request.url).searchParams.get('catalogItemId');
 if(catalogId&&scoped&&!scoped.has(catalogId))throw Error('ROLE_PERMISSION_DENIED');
 if(catalogId)return Response.json({history:(await d1.prepare(`SELECT revision,product_id as productId,product_code as productCode,product_name as productName,category,reason,source_reference as sourceReference,created_by_name as createdByName,created_at as createdAt FROM catalog_identity_events WHERE catalog_item_id=? ORDER BY revision DESC`).bind(catalogId).all()).results});
 const [catalog,products,links]=await Promise.all([d1.prepare('SELECT id,code,name,category FROM inventory_catalog WHERE is_active=1 ORDER BY code,name').all(),d1.prepare('SELECT id,code,name FROM products WHERE is_active=1 ORDER BY code').all(),readCatalogIdentities(d1)]);
 const canEdit=(global||Boolean(authorizedIds?.length))&&await hasRolePermission(user,'warehouse:catalog','edit');
 return Response.json({catalog:scoped?catalog.results.filter(row=>scoped.has(String(row.id))):catalog.results,products:products.results,
  links:scoped?links.filter((row:Record<string,unknown>)=>scoped.has(String(row.catalogItemId))):links,canEdit,editableCatalogItemIds:canEdit?authorizedIds:[]});
}catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return fail(error);}}
export async function POST(request:Request){try{
 const user=await requireSessionUser(request);await requireRolePermission(user,'warehouse','edit');await requireRolePermission(user,'warehouse:catalog','view');await requireRolePermission(user,'warehouse:catalog','edit');
 const global=manager(user), canMap=catalogIdentityEditAllowed(user);
 if(!global&&!canMap&&!warehouseSettingsAllowed(user,'edit'))throw Error('ROLE_PERMISSION_DENIED');
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403});
 const d1=getRuntimeD1(),input=await request.json();
 const id=String(input?.catalogItemId||'');
 if(!global&&!canMap&&!(await scopedCatalogIds(d1,user)).includes(id))throw Error('ROLE_PERMISSION_DENIED');
 const fence=global?undefined:canMap?catalogIdentityEditFence(d1,user):scopedCatalogFence(d1,user,id);
 return Response.json(await saveCatalogIdentity(d1,user,input,fence),{status:201});
}catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return fail(error);}}
