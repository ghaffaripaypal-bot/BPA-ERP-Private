import { activeModuleRecordSql } from './module-cancellation-state.mjs';
import {qcProductionChoices} from './qc-entry.mjs';
import qcSourceTemplates from '../data/qc-source-templates.json' with {type:'json'};
import { resolveQcTemplate, validateQcScrap } from './qc-workspace.mjs';
import {incomingQcScope,incomingSourceIsExempt,readIncomingPolicies} from './qc-incoming-policy.mjs';

export async function qcLookups(d1) {
  const columns=await d1.prepare('PRAGMA table_info(bom_lines)').all();
  const catalogJoin=columns.results.some(c=>c.name==='catalog_item_id')
    ? "c.id=b.catalog_item_id" : "c.code=b.item_code AND TRIM(b.item_code)<>''";
  const [stock, catalog, products, definitions, modules, parts, sourceCatalogLinks] = await Promise.all([
    d1.prepare(`SELECT i.id, i.catalog_item_id as catalogItemId, c.code, i.item_name as name,
      i.lot_number as lotNumber, i.unit, i.supplier, w.code as warehouseCode
      FROM inventory_items i JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.is_active=1
      JOIN warehouses w ON w.id=i.warehouse_id AND w.is_active=1 ORDER BY c.code,i.lot_number`).all(),
    d1.prepare('SELECT id,code,name FROM inventory_catalog WHERE is_active=1 ORDER BY code,name').all(),
    d1.prepare('SELECT id,code,name,family FROM products WHERE is_active=1 ORDER BY name').all(),
    d1.prepare('SELECT id,category,code,name FROM master_definitions WHERE is_active=1 ORDER BY category,sort_order,name').all(),
    d1.prepare(`SELECT DISTINCT p.id as productId,p.name as productName,p.family as productFamily,b.section as moduleName
      FROM products p JOIN bom_revisions r ON r.product_id=p.id AND r.status='active'
      JOIN bom_lines b ON b.bom_revision_id=r.id WHERE p.is_active=1 AND TRIM(b.section)<>''
      UNION SELECT p.id,p.name,p.family,m.module_name FROM module_records m JOIN products p ON p.name=m.product_name WHERE p.is_active=1 AND m.record_mode='operational'
      ORDER BY productName,moduleName`).all(),
    d1.prepare(`SELECT DISTINCT p.id as productId,b.section as moduleName,c.id as catalogItemId,c.name,c.code
      FROM products p JOIN bom_revisions r ON r.product_id=p.id AND r.status='active'
      JOIN bom_lines b ON b.bom_revision_id=r.id JOIN inventory_catalog c ON ${catalogJoin} AND c.is_active=1
      WHERE p.is_active=1`).all(),
    d1.prepare('SELECT source_key as sourceKey,catalog_item_id as catalogItemId FROM qc_source_catalog_links').all(),
  ]);
  return { stock:stock.results, catalog:catalog.results, products:products.results, definitions:definitions.results, modules:qcProductionChoices(products.results,modules.results,qcSourceTemplates), parts:[...parts.results,...parts.results.filter(p=>p.moduleName==='ربات پوشر').map(p=>({...p,moduleName:'QC پوشر'}))], sourceCatalogLinks:sourceCatalogLinks.results, incomingPolicies:await readIncomingPolicies(d1) };
}

// Resolve IDs against authoritative current master data before entering the
// existing inspection/warehouse transaction. Never trust client display names.
export async function resolveEntityInspection(d1, input, templates) {
  const lookups = await qcLookups(d1);
  const stage = String(input.stage || '');
  if (!['incoming','imported','injection','in_process','final'].includes(stage)) throw new Error('مرحله کنترل معتبر نیست.');
  let entity, productName='', partName='', lotNumber='', sourceModuleRecordId='', traceReference='';
  let receivedQty=Number(input.receivedQty), productionDate=String(input.productionDate || '');
  let inventoryItemId='';
  if (['incoming','imported','injection'].includes(stage)) {
    const stock = input.inventoryItemId ? lookups.stock.find(row => row.id === input.inventoryItemId) : null;
    if(input.inventoryItemId && (!stock || (stage==='injection' && stock.warehouseCode!=='WH-CLEAN')))throw new Error('موجودی معتبر همین قطعه را انتخاب کنید.');
    const sourceKey=String(input.sourceKey||'');
    const source=sourceKey?qcSourceTemplates.find(row=>row.key===sourceKey&&row.stage===stage):null;
    if(sourceKey && (!source || source.importIssues?.some(issue=>!issue.includes('کد مشترک')) || stock || input.catalogItemId))throw new Error('مرجع مستقل QC معتبر نیست.');
    const part=source?null:lookups.catalog.find(row=>row.id===(input.catalogItemId || stock?.catalogItemId));
    if(!source && (!part || (stock && stock.catalogItemId!==part.id)))throw new Error('قطعه و موجودی انتخاب‌شده با هم مطابقت ندارند.');
    if(stage==='incoming'&&source&&incomingSourceIsExempt(source,lookups.catalog,lookups.incomingPolicies,lookups.sourceCatalogLinks))throw new Error('مرجع این کالا از QC ورودی معاف شده است.');
    if(stage==='incoming'&&part&&incomingQcScope(part,templates,qcSourceTemplates,lookups.incomingPolicies).status!=='required')throw new Error('این کالا در دامنه QC ورودی نیست؛ مسئول QC باید وضعیت آن را تعیین کند.');
    inventoryItemId=stock?.id || ''; productName=partName=source?.label||part.name;lotNumber=stock?.lotNumber || String(input.lotNumber || '').trim();
    if(source)traceReference=`qc-source:${source.key}`;
    entity=source?{stage,sourceKey}:{stage,catalogItemId:part.id};
  } else {
    const product=lookups.products.find(row=>row.id===input.productId);
    if (!product) throw new Error('محصول فعال را انتخاب کنید.');
    const moduleName=stage==='in_process'?String(input.moduleName || ''):'';
    if (stage==='in_process' && !lookups.modules.some(row=>row.productId===product.id && row.moduleName===moduleName)) throw new Error('ماژول مرتبط با محصول را از فهرست انتخاب کنید.');
    entity={stage,productId:product.id,productFamily:product.family,moduleName};productName=product.name;
    sourceModuleRecordId=stage==='in_process'?String(input.sourceModuleRecordId || ''):'';
    if (sourceModuleRecordId) {
      const source=await d1.prepare(`SELECT m.*,o.lot_number as lot FROM module_records m
        LEFT JOIN production_orders o ON o.order_code=m.work_order WHERE m.id=? AND m.record_mode='operational' AND ${activeModuleRecordSql('m.id')}`).bind(sourceModuleRecordId).first();
      if (!source || source.product_name!==product.name || source.module_name!==moduleName) throw new Error('رکورد تولید با ماژول انتخاب‌شده تطابق ندارد.');
      productionDate=source.work_date;receivedQty=source.total_count;lotNumber=source.lot || '';traceReference=`module-record:${source.id}`;
    } else if (stage==='final') lotNumber=String(input.lotNumber || '').trim();
  }
  const resolved=resolveQcTemplate(templates,entity);
  if (!resolved.template) throw new Error(resolved.message);
  const template=resolved.template;
  const definition=(category,key) => {
    const value=String(input[key] || '');
    const row=lookups.definitions.find(d=>d.category===category && d.code===value);
    if (!row) throw new Error(`گزینه معتبر ${category==='machine'?'دستگاه':category==='mold'?'قالب':'مواد اولیه'} را از تعاریف پایه انتخاب کنید.`);
    return row.code;
  };
  const sourceMachine=stage==='injection'?definition('machine','sourceMachine'):'';
  const sourceMold=stage==='injection'?definition('mold','sourceMold'):'';
  const sourceMaterial=stage==='injection'?definition('material','sourceMaterial'):'';
  const layout=JSON.parse(template.layoutJson || '{}');
  const scrap=stage==='in_process'?validateQcScrap(layout.scrapFields || [], input.scrapDetails || [],lookups.parts.filter(p=>p.productId===entity.productId && (entity.moduleName.startsWith('QC ·') || p.moduleName===entity.moduleName))):[];
  const count=key=>{
    const raw=input[key];const number=Number(raw);
    if(raw==null || raw==='' || !Number.isSafeInteger(number) || number<0 || number>receivedQty) throw new Error('تعداد تعمیری باید عدد صحیح بین صفر و کل تولید باشد.');
    return number;
  };
  if (!Number.isSafeInteger(receivedQty) || receivedQty<=0) throw new Error('تعداد کل تولید باید عدد صحیح مثبت باشد.');
  if (input.rejectedQty==null || input.rejectedQty==='' || !Number.isSafeInteger(Number(input.rejectedQty)) || Number(input.rejectedQty)<0) throw new Error('تعداد نمونه مردود باید عدد صحیح نامنفی باشد.');
  return {...input,action:stage==='incoming'||stage==='imported'?'inspect-incoming':'inspect-independent',
    stage:stage==='imported'?'incoming':stage,templateId:template.id,productName,partName,productId:entity.productId || '',
    moduleName:entity.moduleName || '',inventoryItemId,sourceModuleRecordId,lotNumber,traceReference,
    productionDate,receivedQty,sourceMachine,sourceMold,sourceMaterial,
    repairQty:stage==='in_process'?count('repairQty'):0,repairCorrectedQty:stage==='in_process'?count('repairCorrectedQty'):0,
    scrapDetails:scrap,batchCounter:stage==='final'?String(input.batchCounter || '').trim():'',finalizeRelease:false,sourceReleaseId:'',
    workspaceRevision:1};
}

// The older inspection endpoint must honor the same source-to-catalog decision.
export async function incomingTemplateSourceIsExempt(d1,template){
 const sourceKey=JSON.parse(template.layoutJson||'{}').sourceKey;
 if(!sourceKey)return false;
 const source=qcSourceTemplates.find(row=>row.key===sourceKey&&row.stage==='incoming');
 if(!source)return false;
 const lookups=await qcLookups(d1);
 return incomingSourceIsExempt(source,lookups.catalog,lookups.incomingPolicies,lookups.sourceCatalogLinks);
}
