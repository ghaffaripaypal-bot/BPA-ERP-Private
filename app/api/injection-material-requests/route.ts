import {effectiveInjectionDeliverySql,effectiveInjectionStatusSql,injectionReturnBalanceStatement,
 injectionOriginalMovement,injectionPeriodClosed,lateReturnedKgSql,settledUndeliveredSql,undeliveredKgSql} from '../../lib/injection-material-settlement.mjs';
import {compareExactQuantity,exactQuantityDifference,exactQuantitySum} from '../../lib/purchase-receipts.mjs';
import {isSystemOwner} from '../../lib/system-access.mjs';
import {voidInjectionDelivery} from '../../lib/injection-material-void.mjs';
import {beginOperation,operationErrorResponse} from '../../lib/operation-guard.mjs';
import {confirmInjectionReportReturn,injectionReturnDeclarations} from '../../lib/injection-report-return.mjs';
import {inputNumber} from '../../lib/locale-format.mjs';
import { deliverInjectionMaterial, deliveryAmount, isInjectionMassUnit, stockQuantity, shiftMass, softenerCatalogPredicate, rawAssignedCatalog, unassignedOpeningLotSql } from "../../lib/injection-material-delivery.mjs";
import {injectionSourceOrderGuards} from '../../lib/injection-supply.mjs';
import {injectionRequestColor} from '../../lib/injection-request-color.mjs';
import {injectionClipByMold} from '../../lib/injection-clip-identities.mjs';
import {injectionOutputOptions} from '../../lib/injection-output-options.mjs';
import {findInjectionWorkbookReference} from '../../lib/injection-mold-workbook-reference.mjs';
import {isValidJalaliDate} from '../../lib/production-period.mjs';
import {todayInTehran} from '../../lib/factory-integrity.mjs';
import {explicitInjectionMaterialRequestAuthority} from '../../lib/injection-material-request-access.mjs';
import { getD1 } from "../../../db";
import { hasRolePermission, isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { warehouseActionScope } from "../../../db/warehouse-access";

const activeProgramMaterials="FROM inventory_catalog c WHERE c.name=p.material_name AND c.is_active=1";
const programMaterialCatalogId=`(SELECT CASE WHEN COUNT(*)=1 THEN MIN(c.id) ELSE '' END ${activeProgramMaterials})`;
const programMaterialCatalogCount=`(SELECT COUNT(*) ${activeProgramMaterials})`;

// The most recent edit audit is the revision for the warehouse and requester forms.
const requestRevision=`COALESCE((SELECT event.id FROM audit_events event
  WHERE event.entity_type='injection_material_request' AND event.entity_id=injection_material_requests.id
  AND event.action='edit-request' ORDER BY event.rowid DESC LIMIT 1),'initial')`;
const requestTable='injection_material_requests';
const fields=(includeOrigins=false, includeCorrections=false)=>`SELECT id, request_no as requestNo, request_date as requestDate, machine_code as machineCode,
  mold_code as moldCode, part_name as partName, material_item_id as materialItemId, material_name as materialName,
  material_lot as materialLot, requested_material_catalog_id AS requestedMaterialCatalogId, requested_kg as requestedKg, approved_kg as approvedKg, ${effectiveInjectionDeliverySql(requestTable)} as deliveredKg,
  consumed_kg as consumedKg, delivered_color_grams as deliveredColorGrams, delivered_color_item_id as deliveredColorItemId, delivered_color_name as deliveredColorName, delivered_color_lot as deliveredColorLot, delivery_request_key as deliveryRequestKey, delivery_user_id as deliveryUserId, delivery_original_kg as deliveryOriginalKg, color_type as colorType, color_name as colorName, color_code as colorCode,
  color_weight_kg as colorWeightKg, color_percent as colorPercent, softener_weight_grams as softenerWeightGrams, drying_temperature as dryingTemperature, drying_duration_minutes as dryingDurationMinutes,
  (SELECT grams FROM injection_softener_deliveries s WHERE s.request_id=injection_material_requests.id) as deliveredSoftenerGrams,
  (SELECT stock_item_id FROM injection_softener_deliveries s WHERE s.request_id=injection_material_requests.id) as deliveredSoftenerItemId,
  (SELECT item_name FROM injection_softener_deliveries s WHERE s.request_id=injection_material_requests.id) as deliveredSoftenerName,
  (SELECT lot_number FROM injection_softener_deliveries s WHERE s.request_id=injection_material_requests.id) as deliveredSoftenerLot,
  ${effectiveInjectionStatusSql(requestTable)} as status, notes, requested_by_name as requestedByName, approved_by_name as approvedByName, approved_at as approvedAt,
  delivered_by_name as deliveredByName, delivered_at as deliveredAt, created_at as createdAt,
  (SELECT CASE WHEN c.is_active=1 THEN i.catalog_item_id ELSE '' END FROM inventory_items i LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id WHERE i.id=injection_material_requests.material_item_id) AS materialCatalogItemId,
  (SELECT CASE WHEN w.code='WH-RAW' AND w.is_active=1 THEN 1 ELSE 0 END FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id WHERE i.id=injection_material_requests.material_item_id) AS materialWarehouseValid,
  (SELECT program_row_id FROM injection_material_program_links WHERE request_id=injection_material_requests.id) as programRowId,
  (SELECT p.status FROM injection_material_program_links m JOIN injection_weekly_plans p ON p.id=m.program_row_id WHERE m.request_id=injection_material_requests.id) as programStatus,
  (SELECT c.name FROM injection_material_program_links m JOIN injection_supply_links s ON s.program_row_id=m.program_row_id JOIN inventory_catalog c ON c.id=s.catalog_item_id WHERE m.request_id=injection_material_requests.id) as expectedOutputName
  ${includeCorrections?`,
  (SELECT s.catalog_item_id FROM injection_material_program_links m JOIN injection_supply_links s ON s.program_row_id=m.program_row_id WHERE m.request_id=injection_material_requests.id) AS expectedOutputCatalogId,
  ${undeliveredKgSql(requestTable)} AS undeliveredKg, ${settledUndeliveredSql(requestTable)} AS undeliveredSettled,
  ${lateReturnedKgSql(requestTable)} AS lateReturnedKg, delivered_kg AS storedDeliveredKg,
  requested_by_user_id AS requesterId, ${requestRevision} AS requestRevision`:""}
  ${includeOrigins?", (SELECT return_audit_id FROM injection_return_stock_origins o WHERE o.item_id=injection_material_requests.material_item_id) AS returnOriginId":""} FROM injection_material_requests`;

async function ensureSchema() { return getD1(); }

type SessionUser = Awaited<ReturnType<typeof requireSessionUser>>;

async function rawCustody(d1: D1Database,user: SessionUser,action: "approve" | "edit") {
  const raw=await d1.prepare("SELECT id FROM warehouses WHERE code='WH-RAW' AND is_active=1").first<{id:string}>();
  return Boolean(raw&&await warehouseActionScope(d1,user,raw.id,action));
}

async function data(d1: D1Database,user: SessionUser) {
  const includeOrigins=Boolean(await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_return_stock_origins'").first());
  const [requests, materials, assignedMaterials] = await Promise.all([
    d1.prepare(`${fields(includeOrigins,true)} WHERE id IN (SELECT id FROM injection_material_requests ORDER BY created_at DESC LIMIT 250) OR status IN ('requested','approved','delivered','in_use') OR id IN (SELECT m.request_id FROM injection_material_program_links m JOIN injection_weekly_plans p ON p.id=m.program_row_id WHERE p.status IN ('approved','in_progress')) ORDER BY created_at DESC`).all(),
    d1.prepare(`SELECT i.id, i.item_name as itemName, i.lot_number as lotNumber, i.current_qty as currentQty, i.catalog_item_id AS catalogItemId,
      c.code, c.base_unit AS catalogUnit,
      EXISTS(SELECT 1 FROM inventory_catalog c WHERE c.id=i.catalog_item_id AND ${softenerCatalogPredicate}) AS isSoftener,
      i.unit, i.supplier ${includeOrigins?", (SELECT return_audit_id FROM injection_return_stock_origins o WHERE o.item_id=i.id) AS returnOriginId":""} FROM inventory_items i JOIN warehouses w ON w.id = i.warehouse_id LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.is_active=1
      WHERE w.code = 'WH-RAW' AND w.is_active = 1 AND NOT (${unassignedOpeningLotSql}) ORDER BY i.item_name, i.lot_number`).all(),
    d1.prepare(`SELECT c.id,c.code,c.name AS itemName,c.base_unit AS unit ${rawAssignedCatalog} ORDER BY c.code,c.id`).all(),
  ]);
  const programs=await d1.prepare(`SELECT p.id,p.machine_code AS machineCode,p.mold_code AS moldCode,p.part_name AS partName,p.material_name AS materialName,p.start_date AS startDate,p.end_date AS endDate,
    ${programMaterialCatalogId} AS materialCatalogId,
    (SELECT s.catalog_item_id FROM injection_supply_links s WHERE s.program_row_id=p.id) AS outputCatalogId,
    (SELECT c.name FROM injection_supply_links s JOIN inventory_catalog c ON c.id=s.catalog_item_id WHERE s.program_row_id=p.id AND c.is_active=1) AS outputName
    FROM injection_weekly_plans p WHERE p.status IN ('approved','in_progress') ORDER BY p.start_date,p.id`).all();
  const [canCreate,canApprove,canReturn]=await Promise.all([
    (async()=>await hasRolePermission(user,'forms','record')&&await hasRolePermission(user,'warehouse:injection','record')&&await explicitInjectionMaterialRequestAuthority(d1,user,isProductionManager(user)))(),
    (async()=>await hasRolePermission(user,'warehouse','approve')&&await hasRolePermission(user,'warehouse:injection','approve')&&await rawCustody(d1,user,'approve'))(),
    (async()=>await hasRolePermission(user,'warehouse','edit')&&await hasRolePermission(user,'warehouse:injection','edit')&&await rawCustody(d1,user,'edit'))(),
  ]);
  const outputOptions=await injectionOutputOptions(d1);
  const allowedOutput=(moldCode:string,id:unknown)=>!id||!injectionClipByMold(moldCode)||Boolean(outputOptions.outputCatalogByMold[moldCode]?.some((item:{id:string})=>item.id===id));
  const visibleRequests=requests.results.map(({requesterId,expectedOutputCatalogId,storedDeliveredKg,lateReturnedKg,...row})=>({
    ...row, expectedOutputName:allowedOutput(String(row.moldCode||''),expectedOutputCatalogId)?row.expectedOutputName:'', canCorrect:canCreate&&requesterId===user.id&&row.status==='requested',
  }));
  return { requests: visibleRequests, materials: materials.results,assignedMaterials:assignedMaterials.results,programOptions:programs.results.filter(row=>allowedOutput(String(row.moldCode||''),row.outputCatalogId)),...outputOptions,returnDeclarations:canApprove?await injectionReturnDeclarations(d1,includeOrigins):[],capabilities:{canCreate,canApprove,canReturn,canVoid:canApprove&&isSystemOwner(user)} };
}

function value(payload: Record<string, unknown>, key: string) { return String(payload[key] ?? "").trim(); }
function amount(payload: Record<string, unknown>, key: string) { return Math.max(0, inputNumber(payload[key]) || 0); }

function fieldsForEdit(row: Record<string,unknown>) {
  const {requestDate,machineCode,moldCode,partName,materialItemId,materialName,materialLot,requestedMaterialCatalogId,
    requestedKg,colorType,colorName,colorCode,colorWeightKg,colorPercent,softenerWeightGrams,dryingTemperature,
    dryingDurationMinutes,notes,programRowId,status}=row;
  return {requestDate,machineCode,moldCode,partName,materialItemId,materialName,materialLot,requestedMaterialCatalogId,
    requestedKg,colorType,colorName,colorCode,colorWeightKg,colorPercent,softenerWeightGrams,dryingTemperature,
    dryingDurationMinutes,notes,programRowId,status};
}

function correctionAudit(d1: D1Database,user: SessionUser,action: string,id: string,reason: string,before: unknown,after: unknown) {
  return d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
    VALUES(?,'warehouse',?,'injection_material_request',?,?,?,?,?,?)`).bind(
    'AUD-'+crypto.randomUUID(),action,id,reason,JSON.stringify(before),JSON.stringify(after),user.id,user.displayName);
}

export async function GET(request: Request) {
  try { const user=await requireSessionUser(request); await requireRolePermission(user,'warehouse:injection','view');
    const query=new URL(request.url).searchParams;
    if(query.get('report')==='1'){
      const {readReportPage}=await import('../../lib/report-page.mjs');
      const page=await readReportPage(await ensureSchema(),fields().replace('created_at as createdAt','created_at as createdAt, created_at as pageAt'),'created_at',query,['createdAt','approvedAt','deliveredAt']);
      return Response.json({requests:page.rows,nextCursor:page.nextCursor});
    }
    const result=await data(await ensureSchema(),user);
    const includeReference=request.headers.get('X-BPA-Injection-Workbook')==='entry';
    const outputCatalogByMold=includeReference?Object.fromEntries(Object.entries(result.outputCatalogByMold).map(([mold,options])=>[mold,options.map((option:{id:string;code:string;name:string})=>({
      ...option,workbookReference:findInjectionWorkbookReference(option.code,mold,option.id),
    }))])):result.outputCatalogByMold;
    return Response.json({...result,outputCatalogByMold},{headers:{'Cache-Control':'private, no-store','Vary':'X-BPA-Injection-Workbook'}}); }
  catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403}); return Response.json({ error: error instanceof Error ? error.message : "دریافت درخواست مواد تزریق انجام نشد." }, { status: error instanceof Error && error.message==='ROLE_PERMISSION_DENIED'?403:error instanceof Error && error.message==='AUTH_REQUIRED'?401:500 }); }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = value(payload, "action") || "create";
    const correction=action==='edit-request'||action==='cancel-request';
    await requireRolePermission(user,'warehouse:injection',action==='create'||correction?'record':['approve','deliver','void-delivery','confirm-report-return','settle-undelivered'].includes(action)?'approve':'edit');
    const d1 = await ensureSchema();
    if (action === "create" || correction) {
      await requireRolePermission(user, "forms", "record");
      if (!await explicitInjectionMaterialRequestAuthority(d1,user,isProductionManager(user))) return Response.json({ error: "مجوز ثبت درخواست مواد تزریق فعال نیست." }, { status: 403 });
      // Older API clients that omit the key keep their one-shot registration contract.
      const operation=action==='create'&&request.headers.has('Idempotency-Key')
        ?await beginOperation(d1,request,user.id,'injection-material:create',payload):null;
      const saveRequest=async()=>{
        const requestId=value(payload,'id');
        const prior=correction?await d1.prepare(`${fields(false,true)} WHERE id=? AND requested_by_user_id=?`)
          .bind(requestId,user.id).first<Record<string,unknown>>():null;
        const expectedRevision=value(payload,'requestRevision');
        if(correction&&!prior)return Response.json({error:'درخواست خودتان پیدا نشد.'},{status:404});
        if(prior&&(prior.status!=='requested'||prior.requestRevision!==expectedRevision)){
          return Response.json({error:'درخواست بررسی یا تغییر کرده است؛ فهرست را تازه‌سازی کنید.'},{status:409});
        }
        const correctionGuard=()=>d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_material_requests
          WHERE id=? AND requested_by_user_id=? AND status='requested' AND ${requestRevision}=?)
          THEN 1 ELSE json('INJECTION_CORRECTION_CONFLICT') END`).bind(requestId,user.id,expectedRevision);
        if(action==='cancel-request'&&prior){
          const reason=value(payload,'reason');
          if(!reason||reason.length>1000)return Response.json({error:'علت لغو را تا ۱۰۰۰ نویسه وارد کنید.'},{status:400});
          const before=fieldsForEdit(prior);
          await d1.batch([correctionGuard(),
            d1.prepare("UPDATE injection_material_requests SET status='cancelled' WHERE id=?").bind(requestId),
            correctionAudit(d1,user,action,requestId,reason,before,{...before,status:'cancelled'}),
          ]);
          return Response.json(await data(d1,user),{status:201});
        }
        if(prior&&!isValidJalaliDate(value(payload,'requestDate'))){
          return Response.json({error:'تاریخ شمسی معتبر را انتخاب کنید.'},{status:400});
        }
        const mold = await d1.prepare("SELECT code,name FROM master_definitions WHERE category='mold' AND code=? AND is_active=1").bind(value(payload,"moldCode")).first<{code:string;name:string}>();
        if(!mold)return Response.json({error:"قالب فعال را از فهرست انتخاب کنید."},{status:400});
        const programRowId=value(payload,'programRowId');
        const hasLinkedProgram=await d1.prepare("SELECT 1 FROM injection_weekly_plans p JOIN injection_supply_links s ON s.program_row_id=p.id WHERE p.status IN ('approved','in_progress') LIMIT 1").first();
        if(!prior&&!programRowId&&hasLinkedProgram)return Response.json({error:'ردیف برنامهٔ تأییدشدهٔ تزریق را برای درخواست مواد انتخاب کنید.'},{status:409});
        if(prior&&programRowId!==String(prior.programRowId??''))return Response.json({error:'برای تغییر برنامه، این درخواست را لغو کنید و درخواست تازه بفرستید.'},{status:409});
        const program=programRowId?await d1.prepare(`SELECT p.id,p.machine_code,p.mold_code,p.material_name AS materialName,
          ${programMaterialCatalogId} AS materialCatalogId,${programMaterialCatalogCount} AS materialCatalogCount
          FROM injection_weekly_plans p WHERE p.id=? AND p.status IN ('approved','in_progress')`)
          .bind(programRowId).first<{id:string;machine_code:string;mold_code:string;materialName:string;materialCatalogId:string;materialCatalogCount:number}>():null;
        if(programRowId&&(!program||program.machine_code!==value(payload,'machineCode')||program.mold_code!==mold.code))return Response.json({error:'برنامه باید تأییدشده و دستگاه و قالب آن با درخواست یکسان باشد.'},{status:409});
        const hoursText=value(payload,"dryingDurationHours").replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace('٫','.');
        const hours=Number(hoursText||0);
        if(!Number.isFinite(hours)||hours<0||!Number.isSafeInteger(Math.round(hours*60)))return Response.json({error:"زمان خشک‌کن باید تعداد ساعت معتبر و نامنفی باشد."},{status:400});
        const dryingMinutes=Math.round(hours*60);
        const materialItemId=value(payload,'materialItemId'),materialCatalogId=value(payload,'materialCatalogId');
        const requestedKg=amount(payload,'requestedKg');
        if(Boolean(materialItemId)===Boolean(materialCatalogId)||requestedKg<=0)return Response.json({error:'یک مادهٔ اولیه و وزن درخواستی معتبر انتخاب کنید.'},{status:400});
        const assigned=materialCatalogId
          ? await d1.prepare(`SELECT c.name AS itemName,c.base_unit AS unit ${rawAssignedCatalog} AND c.id=?`).bind(materialCatalogId).first<{itemName:string;unit:string}>()
          : null;
        const stock=materialItemId
          ? await d1.prepare(`SELECT i.item_name AS itemName,i.lot_number AS lotNumber,i.unit,COALESCE(i.catalog_item_id,'') AS catalogItemId,
            COALESCE(c.base_unit,'') AS catalogUnit,${unassignedOpeningLotSql} AS unassignedOpeningLot FROM inventory_items i
            JOIN warehouses w ON w.id=i.warehouse_id LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.is_active=1
            WHERE i.id=? AND w.code='WH-RAW' AND w.is_active=1`).bind(materialItemId)
            .first<{itemName:string;lotNumber:string;unit:string;catalogItemId:string;catalogUnit:string;unassignedOpeningLot:number}>()
          : null;
        if(!stock&&!assigned)return Response.json({error:'ردیف موجودی یا شناسنامهٔ فعالِ تخصیص‌یافته در انبار مواد اولیه پیدا نشد.'},{status:400});
        if(stock?.unassignedOpeningLot)return Response.json({error:'برای درخواست ماده با ماندهٔ اولیهٔ بدون Lot، شناسنامهٔ کالا را انتخاب کنید.'},{status:400});
        if(stock&&!program&&!isInjectionMassUnit(stock.unit))return Response.json({error:'واحد موجودی ماده باید گرم یا کیلوگرم باشد.'},{status:400});
        if(assigned&&program&&program.materialCatalogId!==materialCatalogId)return Response.json({error:'شناسنامهٔ ماده باید با مادهٔ تعریف‌شده در برنامهٔ تزریق یکسان باشد.'},{status:409});
        const materialGuards=assigned?[d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 ${rawAssignedCatalog}
          AND c.id=? AND c.name=? AND c.base_unit=?) THEN 1 ELSE json('INJECTION_CATALOG_CONFLICT') END`)
          .bind(materialCatalogId,assigned.itemName,assigned.unit)]:[];
        if(assigned&&program)materialGuards.push(d1.prepare(`SELECT CASE WHEN EXISTS(
          SELECT 1 FROM injection_weekly_plans p WHERE p.id=? AND ${programMaterialCatalogId}=?
        ) THEN 1 ELSE json('INJECTION_CATALOG_CONFLICT') END`).bind(program.id,materialCatalogId));
        if(stock&&program){
          const sameCatalog=program.materialCatalogId&&stock.catalogItemId===program.materialCatalogId&&isInjectionMassUnit(stock.catalogUnit);
          // Old stock may predate catalog links. Require exact identity by name
          // only when the program material has no active catalog identity.
          const sameLegacyMaterial=program.materialCatalogCount===0&&!stock.catalogItemId&&
            Boolean(program.materialName)&&stock.itemName===program.materialName;
          if((!sameCatalog&&!sameLegacyMaterial)||!isInjectionMassUnit(stock.unit)){
            return Response.json({error:'Lot انتخابی باید متعلق به مادهٔ همان برنامه و دارای واحد گرم یا کیلوگرم باشد.'},{status:409});
          }
          materialGuards.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_weekly_plans p
            WHERE p.id=? AND p.material_name=? AND ${programMaterialCatalogId}=? AND ${programMaterialCatalogCount}=?)
            THEN 1 ELSE json('INJECTION_CATALOG_CONFLICT') END`)
            .bind(program.id,program.materialName,program.materialCatalogId,program.materialCatalogCount));
        }
        if(stock){
          materialGuards.push(d1.prepare(`SELECT CASE WHEN EXISTS(
            SELECT 1 FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id
            LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.is_active=1
            WHERE i.id=? AND i.item_name=? AND i.lot_number=? AND w.code='WH-RAW' AND w.is_active=1 AND NOT (${unassignedOpeningLotSql})
            AND COALESCE(i.catalog_item_id,'')=? AND i.unit=? AND COALESCE(c.base_unit,'')=?
            ) THEN 1 ELSE json('INJECTION_CATALOG_CONFLICT') END`)
            .bind(materialItemId,stock.itemName,stock.lotNumber,stock.catalogItemId,stock.unit,stock.catalogUnit));
        }

        if(prior&&(!Object.hasOwn(payload,'colorWeightGrams')||
          (Number(prior.colorWeightKg)===0&&Number(prior.colorPercent)>0&&!value(payload,'colorWeightGrams')))){
          return Response.json({error:'وزن رنگ درخواستی را به گرم مشخص کنید.'},{status:400});
        }
        const color = Object.hasOwn(payload, "colorWeightGrams")
          ? injectionRequestColor(requestedKg, payload.colorWeightGrams)
          : {colorWeightKg: amount(payload, "colorWeightKg"), colorPercent: amount(payload, "colorPercent")};
        if (!color) return Response.json({error: "وزن رنگ به گرم باید عدد معتبر و نامنفی باشد."}, {status:400});
        const rawSoftener=payload.softenerWeightGrams;
        const hasSoftener=rawSoftener!==undefined&&rawSoftener!=='';
        if(hasSoftener&&(!['number','string'].includes(typeof rawSoftener)||!String(rawSoftener).trim()||!Number.isFinite(inputNumber(rawSoftener))||inputNumber(rawSoftener)<0))return Response.json({error:'وزن نرم‌کننده به گرم باید عدد معتبر و نامنفی باشد.'},{status:400});
        const softenerWeightGrams=hasSoftener?inputNumber(rawSoftener):null;
        const entry={
          requestDate:value(payload,'requestDate'),machineCode:value(payload,'machineCode'),moldCode:mold.code,partName:mold.name,
          materialItemId,materialName:stock?.itemName??assigned!.itemName,materialLot:stock?.lotNumber??'',
          requestedMaterialCatalogId:materialCatalogId||null,requestedKg,colorType:value(payload,'colorType'),
          colorName:value(payload,'colorName'),colorCode:value(payload,'colorCode'),...color,softenerWeightGrams,
          dryingTemperature:amount(payload,'dryingTemperature'),dryingDurationMinutes:dryingMinutes,
          notes:Object.hasOwn(payload,'notes')?value(payload,'notes'):String(prior?.notes??''),
        };
        const params=[entry.requestDate,entry.machineCode,entry.moldCode,entry.partName,entry.materialItemId,
          entry.materialName,entry.materialLot,entry.requestedMaterialCatalogId,entry.requestedKg,entry.colorType,
          entry.colorName,entry.colorCode,entry.colorWeightKg,entry.colorPercent,entry.softenerWeightGrams,
          entry.dryingTemperature,entry.dryingDurationMinutes,entry.notes];
        const sourceGuards=program?[...injectionSourceOrderGuards(d1,[program.id]),
          d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_weekly_plans WHERE id=? AND status IN ('approved','in_progress') AND machine_code=? AND mold_code=?) THEN 1 ELSE json('INJECTION_SUPPLY_CONFLICT') END").bind(program.id,program.machine_code,program.mold_code),
        ]:[];
        if(prior){
          const before=fieldsForEdit(prior);
          await d1.batch([correctionGuard(),...materialGuards,...sourceGuards,
            d1.prepare(`UPDATE injection_material_requests SET request_date=?,machine_code=?,mold_code=?,part_name=?,
              material_item_id=?,material_name=?,material_lot=?,requested_material_catalog_id=?,requested_kg=?,
              color_type=?,color_name=?,color_code=?,color_weight_kg=?,color_percent=?,softener_weight_grams=?,
              drying_temperature=?,drying_duration_minutes=?,notes=? WHERE id=?`).bind(...params,requestId),
            correctionAudit(d1,user,action,requestId,'اصلاح درخواست مواد تزریق',before,{...before,...entry}),
          ]);
          return Response.json(await data(d1,user),{status:201});
        }
        const id = `IMR-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
        const requestNo = `MR-${String(Date.now()).slice(-9)}-${id.slice(4,12)}`;
        const insert=d1.prepare(`INSERT INTO injection_material_requests (id, request_no, request_date, machine_code, mold_code,
          part_name, material_item_id, material_name, material_lot, requested_material_catalog_id, requested_kg, color_type, color_name, color_code,
          color_weight_kg, color_percent, softener_weight_grams, drying_temperature, drying_duration_minutes, notes, requested_by_user_id, requested_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id,requestNo,...params,user.id,user.displayName);
        const statements=[...materialGuards,...sourceGuards,insert];
        if(program)statements.push(d1.prepare('INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES(?,?,?,?)').bind(id,program.id,user.id,user.displayName));
        if(operation)await operation.commit(statements,{id});else await d1.batch(statements);
        return Response.json(await data(d1,user),{status:201});
      };
      return operation?await operation.run(saveRequest,async()=>Response.json(await data(d1,user)),
        'وضعیت درخواست یا موجودی تغییر کرده است؛ اطلاعات را تازه‌سازی کنید. ثبت انجام نشد.'):await saveRequest();
    } else {
      const warehouseAction=['approve','deliver','void-delivery','confirm-report-return','settle-undelivered'].includes(action)?'approve':'edit';
      await requireRolePermission(user,"warehouse",warehouseAction);
      if(!await rawCustody(d1,user,warehouseAction))return Response.json({error:'مجوز این عملیات در انبار مواد اولیه فعال نیست.'},{status:403});
      if(action==='confirm-report-return'){
        const operation=await beginOperation(d1,request,user.id,'injection-material:confirm-report-return',payload);
        return await operation.run(async()=>{
          try{
            const result=await confirmInjectionReportReturn(d1,user,payload);
            if('response' in result)return result.response;
            await operation.commit(result.statements,{id:value(payload,'reportId')});
            return Response.json(await data(d1,user),{status:201});
          }catch(error){
            if(error instanceof Error&&error.message.startsWith('INJECTION_INPUT:'))return Response.json({error:error.message.slice('INJECTION_INPUT:'.length)},{status:400});
            throw error;
          }
        },async()=>Response.json(await data(d1,user)));
      }
      if(action==='void-delivery'&&!isSystemOwner(user))return Response.json({error:'ابطال تحویل اشتباه به اختیار مالک سامانه نیاز دارد.'},{status:403});
      const id = value(payload, "id");
      const current = await d1.prepare(`${fields(false,true)} WHERE id = ?`).bind(id).first<Record<string, unknown>>();
      if (!current) return Response.json({ error: "درخواست مواد پیدا نشد." }, { status: 404 });
      if(action==='settle-undelivered'){
        const remaining=Number(current.undeliveredKg), reason=value(payload,'reason');
        if(!reason||reason.length>1000)return Response.json({error:'علت صرف‌نظر از باقیمانده را تا ۱۰۰۰ نویسه وارد کنید.'},{status:400});
        if(!current.programRowId||!['approved','delivered','in_use','consumed','closed'].includes(String(current.status))
          ||remaining<=0||inputNumber(payload.undeliveredKg)!==remaining){
          return Response.json({error:'وزن تحویل‌نشده تغییر کرده یا قبلاً تعیین تکلیف شده است؛ فهرست را تازه‌سازی کنید.'},{status:409});
        }
        await d1.batch([
          d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_material_requests r
            JOIN injection_material_program_links l ON l.request_id=r.id
            WHERE r.id=? AND l.program_row_id=? AND r.status IN ('approved','delivered','in_use','consumed','closed')
             AND (${undeliveredKgSql('r')})=?) THEN 1 ELSE json('INJECTION_SETTLEMENT_CONFLICT') END`)
            .bind(id,current.programRowId,remaining),
          d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
            VALUES(?,'injection','settle-undelivered','injection_material_request',?,?,?,?,?,?)`)
            .bind('injection-undelivered:'+id,id,reason,JSON.stringify({undeliveredKg:remaining}),
              JSON.stringify({requestNo:current.requestNo,programRowId:current.programRowId,settledKg:remaining}),user.id,user.displayName),
        ]);
      } else if (action === "approve") {
        if(current.status!=="requested")return Response.json({error:"این درخواست قبلاً بررسی شده است؛ فهرست را تازه کنید."},{status:409});
        const untouchedLegacyApproval=current.requestRevision==='initial'&&payload.requestRevision===undefined;
        if(!untouchedLegacyApproval&&payload.requestRevision!==current.requestRevision){
          return Response.json({error:'درخواست ویرایش شده است؛ فهرست را تازه کنید و وزن جدید را بررسی کنید.'},{status:409});
        }
        const approvedKg = payload.approvedKg===undefined ? Number(current.requestedKg) : inputNumber(payload.approvedKg);
        if(!Number.isFinite(approvedKg)||approvedKg<=0)return Response.json({error:'وزن تأییدشده باید عددی بزرگ‌تر از صفر باشد.'},{status:400});
        const approved=await d1.prepare(`UPDATE injection_material_requests SET approved_kg=?,status='approved',approved_by_name=?,approved_at=CURRENT_TIMESTAMP
          WHERE id=? AND status='requested' AND ${requestRevision}=? AND NOT ${settledUndeliveredSql(requestTable)}`).bind(approvedKg,user.displayName,id,current.requestRevision).run();
        if(approved.meta.changes!==1)return Response.json({error:'درخواست بررسی یا تغییر کرده است؛ فهرست را تازه‌سازی کنید.'},{status:409});
      } else if (action === "deliver") {
        if(current.status==="cancelled")return Response.json({error:current.deliveredAt?"تحویل این درخواست ابطال شده است.":"این درخواست لغو شده است."},{status:409});
        const key = request.headers.get("Idempotency-Key")?.trim() || "";
        if (key.length > 200) return Response.json({error:"کلید ثبت معتبر نیست."},{status:400});
        const replayed = await deliverInjectionMaterial(d1, current, payload, user, key);
        return Response.json(await data(d1,user), {status: replayed ? 200 : 201, headers: {"Idempotency-Key":key,"Idempotency-Status":replayed?"replayed":"committed"}});
      } else if (action === "void-delivery") {
        const replayed=await voidInjectionDelivery(d1,current,user,typeof payload.reason==="string"?payload.reason.trim():"");
        return Response.json(await data(d1,user),{status:replayed?200:201});
      } else if (action === "return-remainder") {
        const key=request.headers.get('Idempotency-Key')||'';
        const operation=/^[a-zA-Z0-9-]{16,80}$/.test(key)
          ?await beginOperation(d1,request,user.id,'injection-material:return-remainder',payload):null;
        const register=async()=>{
          const deliveredKg=Number(current.deliveredKg),consumedKg=Number(current.consumedKg);
          if(![deliveredKg,consumedKg].every(kg=>Number.isFinite(kg)&&kg>=0)){
            return Response.json({error:'ماندهٔ سند تحویل معتبر نیست.'},{status:409});
          }
          const remainder=Number(exactQuantityDifference(deliveredKg,consumedKg));
          if(!['delivered','in_use'].includes(String(current.status))||!Number.isFinite(remainder)||remainder<=0){
            return Response.json({error:'باقیمانده‌ای برای برگشت وجود ندارد.'},{status:400});
          }
          const weight=Object.hasOwn(payload,'returnedKg')?payload.returnedKg:payload.deliveredKg;
          if(weight!==undefined&&deliveryAmount(weight,'وزن برگشتی')!==remainder){
            return Response.json({error:'برای برگشت مانده، وزن باید برابر ماندهٔ فعلی همین سند باشد.'},{status:409});
          }
          const stock=await d1.prepare(`SELECT i.id,i.warehouse_id AS warehouseId,i.unit,i.current_qty AS stockQty,i.lot_number AS lot
            FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id WHERE i.id=? AND w.code='WH-RAW' AND w.is_active=1
            AND i.lot_number=?`).bind(String(current.materialItemId),String(current.materialLot)).first<
              {id:string;warehouseId:string;unit:string;stockQty:number;lot:string}>();
          if(!stock||!Number.isFinite(stock.stockQty))return Response.json({error:'ردیف موجودی معتبر با Lot همین سند پیدا نشد.'},{status:409});
          const original=await injectionOriginalMovement(d1,{...stock,stockId:stock.id,requestNo:current.requestNo});
          if(!original.matches)return Response.json({error:'واحد، Lot یا انبار با گردش تحویل اصلی مطابقت ندارد.'},{status:409});
          // Older deliveries used stock units directly.
          const quantity=current.deliveryOriginalKg==null?remainder:stockQuantity(shiftMass(remainder,3),stock.unit);
          const exactStock=exactQuantitySum([stock.stockQty,quantity]),nextStock=Number(exactStock);
          if(!Number.isFinite(nextStock)||nextStock<=stock.stockQty||nextStock>Number.MAX_SAFE_INTEGER||compareExactQuantity(nextStock,exactStock)!==0){
            return Response.json({error:'مقدار جدید موجودی قابل ثبت نیست.'},{status:409});
          }
          const date=todayInTehran(),movementId='MOV-'+crypto.randomUUID();
          if(await injectionPeriodClosed(d1,date))return Response.json({error:'ماه تاریخ واقعی برگشت بسته است.'},{status:409});
          const balance=await injectionReturnBalanceStatement(d1,user,{
            id,requestNo:current.requestNo,requestDate:current.requestDate,stockId:stock.id,lot:stock.lot,unit:stock.unit,
            status:current.status,originalMovementId:original.originalMovementId,storedDeliveredKg:Number(current.storedDeliveredKg),lateReturnedKg:Number(current.lateReturnedKg),
            deliveredKg,consumedKg,
          },{kg:remainder,nextDelivered:consumedKg,date,movementId});
          const statements=[
            d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM injection_material_requests r WHERE r.id=? AND r.request_date=?
              AND r.status IN ('delivered','in_use') AND r.material_item_id=? AND r.material_lot=? AND r.delivered_kg=?
              AND r.consumed_kg=? AND (${lateReturnedKgSql('r')})=?)
              AND EXISTS(SELECT 1 FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id
               WHERE i.id=? AND i.warehouse_id=? AND i.unit=? AND i.lot_number=? AND i.current_qty=? AND w.code='WH-RAW' AND w.is_active=1)
              THEN 1 ELSE json('INJECTION_RETURN_CONFLICT') END`).bind(id,current.requestDate,stock.id,stock.lot,current.storedDeliveredKg,
               current.consumedKg,current.lateReturnedKg,stock.id,stock.warehouseId,stock.unit,stock.lot,stock.stockQty),
            balance,
            d1.prepare("UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=?").bind(nextStock,date,stock.id),
            d1.prepare(`INSERT INTO inventory_movements (id,movement_type,warehouse_id,item_id,item_name,unit,quantity,
              lot_number,movement_date,requester_name,deliverer_name,keeper_name,reference_no,notes,created_by_user_id,created_by_name)
              VALUES (?,'return',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
              .bind(movementId,stock.warehouseId,stock.id,current.materialName,stock.unit,quantity,stock.lot,date,current.requestedByName,
                user.displayName,user.displayName,current.requestNo,'برگشت باقیمانده مواد نو تزریق',user.id,user.displayName),
          ];
          if(operation)await operation.commit(statements,{id});else await d1.batch(statements);
          return Response.json(await data(d1,user),{status:201});
        };
        return operation?await operation.run(register,async()=>Response.json(await data(d1,user))):await register();
      } else return Response.json({ error: "عملیات درخواست مواد شناخته نشد." }, { status: 400 });
    }
    return Response.json(await data(d1,user), { status: 201 });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const operational=operationErrorResponse(error);if(operational)return operational;
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    const message = error instanceof Error ? error.message : "ثبت درخواست مواد انجام نشد.";
    if (message.startsWith("INJECTION_INPUT:")) return Response.json({error:message.slice("INJECTION_INPUT:".length)},{status:400});
    if (message==="INJECTION_VOID_CONFLICT")return Response.json({error:"ابطال ممکن نیست. وضعیت تحویل، گردش‌های خروج، هویت موجودی و سابقهٔ مصرف یا اتصال به برنامه را بررسی کنید."},{status:409});
    if (/malformed JSON|INJECTION_.*CONFLICT/i.test(message)) return Response.json({ error: "وضعیت درخواست یا موجودی تغییر کرده است؛ اطلاعات را تازه‌سازی کنید. هیچ تغییر ناقصی ثبت نشد." }, { status: 409 });
    return Response.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : message === "ROLE_PERMISSION_DENIED" ? 403 : 500 });
  }
}
