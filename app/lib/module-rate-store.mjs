import {activityProducts,activityProductMatches,isSharedTrocar} from './production-activity.mjs';
import {latinDigits} from './production-period.mjs';
import {reportDate} from './management-report-filters.mjs';
import {moduleStandard} from './production-standards.mjs';
import {effectiveModuleRate,moduleRateError} from './module-rate-history.mjs';
import {ProductionRevisionError} from './production-revision-error.mjs';
import {definitionRevisionGuard} from './assembly-module-store.mjs';
import {beginOperation} from './operation-guard.mjs';

const conflict='نسخهٔ نرخ تغییر کرده یا تاریخ اجرا با سابقه هم‌پوشانی دارد. فهرست را تازه کنید.';
const invalid=error=>Response.json({error},{status:400});

// The form submits names. Never pick an arbitrary ID for duplicate active names.
// A shared production activity has its own identity, separate from its stock products.
async function rateProducts(d1) {
  const {results}=await d1.prepare('SELECT id,code,name,is_active AS isActive FROM products WHERE is_active=1 ORDER BY name').all();
  const byName=new Map();
  for(const p of activityProducts(results,{recordMode:'operational',includeReadyObservations:true})){
    if(isSharedTrocar(p.name)!==p.shared)continue;
    const ids=p.shared?results.filter(row=>activityProductMatches(row.name,p.name)).map(row=>row.id):[p.id];
    byName.set(p.name,byName.has(p.name)?null:{key:JSON.stringify([p.shared?'activity':'product',p.id]),ids,name:p.name,shared:p.shared});
  }
  return new Map([...byName].filter(([,p])=>p));
}

const fields='module_name AS moduleName, effective_from AS effectiveFrom, min_per_hour AS minPerHour, max_per_hour AS maxPerHour';
async function history(d1,product,manager=false) {
  if(!product)return [];
  const details=manager?', revision, created_by_name AS actorName, created_at AS createdAt':'';
  return (await d1.prepare(`SELECT ${fields}${details} FROM module_rate_history
    WHERE product_key=? ORDER BY module_name, effective_from`).bind(product.key).all()).results;
}

// Bind the selection to its source, including routes with no dated rate yet.
function rateIdentity(product,option) {
  return JSON.stringify([product.key,option.label,option.definitionId,option.entityKey,option.moduleNo]);
}

export function staleRateIdentity() {
  return Response.json({code:'MODULE_RATE_STALE',error:'محصول یا مرحله تغییر کرده است. فهرست را تازه و پیش‌نمایش را دوباره بررسی کنید.'},{status:409});
}

export async function previewRates(d1,productName,routes) {
  const product=(await rateProducts(d1)).get(productName);
  return {rateHistory:await history(d1,product),
    routes:routes.map(option=>({...option,rateIdentity:product?rateIdentity(product,option):undefined}))};
}

// Guard the same product and last applicable revision inside the document batch.
// A later version outside this work day does not invalidate its snapshot.
function rateFence(d1,product,moduleName,day,revision) {
  return d1.prepare(`SELECT CASE WHEN
    (SELECT COUNT(*) FROM products WHERE is_active=1 AND id IN(SELECT value FROM json_each(?)))=?
    AND (? OR ((SELECT COUNT(*) FROM products WHERE is_active=1 AND name=?)=1
      AND EXISTS(SELECT 1 FROM products WHERE id=? AND name=? AND is_active=1)))
    AND COALESCE((SELECT MAX(revision) FROM module_rate_history
      WHERE product_key=? AND module_name=? AND effective_from<=?),0)=?
    THEN 1 ELSE json('MODULE_RATE_CONFLICT') END`)
    .bind(JSON.stringify(product.ids),product.ids.length,Number(product.shared),product.name,product.ids[0],product.name,
      product.key,moduleName,day,revision);
}

export async function workRate(d1,productName,option,workDate,individual=true) {
  const day=reportDate(workDate);
  if(!day)throw new ProductionRevisionError('تاریخ کار معتبر نیست.');
  if(!option)return {};
  const product=(await rateProducts(d1)).get(productName);
  if(!product)throw new ProductionRevisionError('محصول فعال و یکتا را از فهرست انتخاب کنید.');
  const identity=rateIdentity(product,option);
  // A team uses the selected product but never an individual rate.
  if(!individual)return {identity,guard:rateFence(d1,product,option.label,'',0)};
  const latest=await d1.prepare(`SELECT ${fields}, revision FROM module_rate_history
    WHERE product_key=? AND module_name=? AND effective_from<=? ORDER BY effective_from DESC LIMIT 1`)
    .bind(product.key,option.label,day).first();
  return {identity,standard:effectiveModuleRate(latest?[latest]:[],productName,option,day),
    guard:rateFence(d1,product,option.label,day,latest?.revision||0)};
}

export async function rateCatalog(d1,productName,readRoutes) {
  const products=await rateProducts(d1);
  const headers={'Cache-Control':'private, no-store'};
  const names=[...products.keys()];
  if(!productName)return Response.json({products:names},{headers});
  const product=products.get(productName);
  if(!product)return invalid('محصول فعال و یکتا را انتخاب کنید.');
  const rows=await history(d1,product,true);
  const modules=(await readRoutes()).map(option=>({
    label:option.label,rateIdentity:rateIdentity(product,option),base:moduleStandard(productName,option),history:rows.filter(r=>r.moduleName===option.label),
  }));
  return Response.json({products:names,modules},{headers});
}

export async function saveModuleRate(d1,request,user,payload,readRoutes) {
  const op=await beginOperation(d1,request,user.id,'module:set-rate',payload);
  return op.run(async()=>{
    const {productName,moduleName,minPerHour,maxPerHour,expectedRevision}=payload;
    const error=moduleRateError(minPerHour,maxPerHour,payload.effectiveFrom);
    if(error)return invalid(error);
    const effectiveFrom=latinDigits(payload.effectiveFrom).trim().replaceAll('-','/');
    if(Object.hasOwn(payload,'effectiveTo'))return invalid('پایان اعتبار با شروع نرخ بعدی تعیین می‌شود.');
    const product=(await rateProducts(d1)).get(productName);
    if(!product)return invalid('محصول فعال و یکتا را انتخاب کنید.');
    const option=(await readRoutes()).find(row=>row.label===moduleName);
    if(!option)return invalid('مرحلهٔ مجاز همین محصول را انتخاب کنید.');
    if(payload.expectedRateIdentity!==rateIdentity(product,option))return staleRateIdentity();
    const last=await d1.prepare(`SELECT ${fields}, revision FROM module_rate_history
      WHERE product_key=? AND module_name=? ORDER BY revision DESC LIMIT 1`).bind(product.key,moduleName).first();
    if(expectedRevision!==(last?.revision||0)||last&&effectiveFrom<=last.effectiveFrom)
      return Response.json({error:conflict},{status:409});
    const id=crypto.randomUUID(),revision=expectedRevision+1;
    const before=last||moduleStandard(productName,option)||null;
    const after={productName,moduleName,minPerHour,maxPerHour,effectiveFrom,revision};
    await op.commit([
      ...(option.definitionRevisionId?[definitionRevisionGuard(d1,option.definitionRevisionId)]:[]),
      rateFence(d1,product,moduleName,'9999/12/31',expectedRevision),
      d1.prepare(`INSERT INTO module_rate_history
        (id,product_key,product_name,module_name,revision,effective_from,min_per_hour,max_per_hour,created_by_user_id,created_by_name)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(id,product.key,productName,moduleName,revision,effectiveFrom,minPerHour,maxPerHour,user.id,user.displayName),
      d1.prepare(`INSERT INTO audit_events
        (id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
        VALUES (?,'production','set_module_rate','module_rate',?,'ثبت استاندارد ساعتی مرحله',?,?,?,?)`)
        .bind(crypto.randomUUID(),id,JSON.stringify(before),JSON.stringify(after),user.id,user.displayName),
    ],{id});
    return Response.json({ok:true,id});
  },async result=>Response.json({ok:true,...result,replayed:true}),conflict);
}
