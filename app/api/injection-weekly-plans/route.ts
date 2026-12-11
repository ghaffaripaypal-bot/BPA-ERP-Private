import {planMaterialBlockers,planMaterialCloseGuard} from '../../lib/injection-material-settlement.mjs';
import { hasRolePermission, isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { isQaOwner } from "../../lib/qa-role.mjs";
import { getRuntimeD1 } from "../../../db/runtime-schema";
import {beginOperation,operationErrorResponse} from '../../lib/operation-guard.mjs';
import {normalizeInjectionInput,injectionCapacity,injectionPlanDate} from '../../lib/injection-plan-input.mjs';
import {parseReportDate} from '../../lib/daily-work-report.mjs';
import {canSeeInjectionPlanningQueue,injectionPublishedPlanFilter,injectionReviewerGuard,injectionReviewerUserId,injectionExecutorUserId,injectionWorkflowCapabilities,legacyInjectionWorkflowStages} from "../../lib/injection-workflow-policy.mjs";
import {assignmentStatements,injectionStageNotices} from "../../lib/assigned-notifications.mjs";
import {injectionSupplyStatements,injectionSourceOrderGuards,InjectionSupplyError} from '../../lib/injection-supply.mjs';
import {productionSupplyProjection} from '../../lib/production-supply.mjs';
import {buildWeeklyInjectionSuggestion, validateWeeklyInjectionSelection} from '../../lib/injection-weekly-suggest.mjs';
import {readWeeklyInjectionContext, weeklyInjectionRevisionFence} from '../../lib/injection-weekly-suggest-data.mjs';
import {planningScopeFromUrl} from '../../lib/planning-workspace.mjs';
import {canReadMonthlyPlan} from '../../lib/monthly-plan-policy.mjs';
import {isFactoryManager} from '../../lib/system-access.mjs';
import {warehouseStockViewScope} from '../../lib/warehouse-settings.mjs';

const selectFields = `SELECT id, week_label as weekLabel, plan_id as planId, product_name as productName,
  target_count as targetCount, machine_code as machineCode, replacement_mold_code as replacementMoldCode, replacement_target_count as replacementTargetCount, replacement_material_name as replacementMaterialName, replacement_color_name as replacementColorName, mold_code as moldCode, part_name as partName,
  start_date as startDate, end_date as endDate, material_name as materialName, color_name as colorName,
  protocol_notes as protocolNotes, status, notes, announced_by_user_id as announcedByUserId,
  announced_by_name as announcedByName, created_at as createdAt,
  batch_id as batchId,batch_row_no as batchRowNo,estimated_minutes as estimatedMinutes,available_minutes as availableMinutes,
  updated_by_name as updatedByName, updated_at as updatedAt,
  (SELECT order_id FROM injection_supply_links WHERE program_row_id=injection_weekly_plans.id) as sourceOrderId,
  (SELECT catalog_item_id FROM injection_supply_links WHERE program_row_id=injection_weekly_plans.id) as sourceCatalogItemId,
  (SELECT bom_revision_id FROM injection_supply_links WHERE program_row_id=injection_weekly_plans.id) as sourceBomRevisionId
  FROM injection_weekly_plans`;

const ensureSchema = () => getRuntimeD1();

type SessionUser=Awaited<ReturnType<typeof requireSessionUser>>;
async function workflowCapabilities(d1:D1Database,user:SessionUser){
 const legacy=user.accessResolved?[]:legacyInjectionWorkflowStages(user,{manager:isProductionManager(user),qa:isQaOwner(user),executorId:await injectionExecutorUserId(d1)});
 return injectionWorkflowCapabilities(user,(view:string,action:'view'|'record'|'edit'|'approve')=>hasRolePermission(user,view,action),legacy);
}
const noStageAccess=()=>Response.json({error:'مجوز این مرحله از گردش برنامه تزریق فعال نیست.'},{status:403});

const staleSuggestion = (error = 'اطلاعات هفته تغییر کرده است. پیشنهاد را تازه کنید.') =>
  Response.json({error,code:'INJECTION_SUGGESTION_STALE'},{status:409});

function suggestionSource(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const {weekStart,revision,month='',product=''} = value as Record<string, unknown>;
  if (typeof weekStart!=='string' || weekStart.length>20 || typeof revision!=='string' || !/^[0-9a-f]{64}$/.test(revision)
      || typeof month!=='string' || month.length>25 || typeof product!=='string' || product.length>240) return null;
  return {date:weekStart,revision,...planningScopeFromUrl(new URLSearchParams({planningMonth:month,planningProduct:product}).toString())};
}

type Coverage = {warehouseCode:string;kind:string;quantity:number};

function presentCoverage(coverage: Coverage[], visible: Set<string>) {
  const grouped = new Map<string,Coverage>();
  for (const entry of coverage) {
    const warehouseCode = visible.has(entry.warehouseCode) ? entry.warehouseCode : '';
    const key = JSON.stringify([warehouseCode,entry.kind]);
    const quantity = (grouped.get(key)?.quantity??0) + entry.quantity;
    grouped.set(key,{warehouseCode,kind:entry.kind,quantity});
  }
  return [...grouped.values()];
}

async function visibleSuggestionWarehouses(d1:D1Database,user:SessionUser) {
  if (!await hasRolePermission(user,'warehouse','view')) return new Set<string>();
  const all = isProductionManager(user) || isFactoryManager(user) || user.roleTitle.includes('سرپرست انبارها');
  const scope = warehouseStockViewScope(user,all);
  const {results} = await d1.prepare('SELECT w.code FROM warehouses w WHERE w.is_active=1 AND '+scope.sql)
    .bind(...scope.args).all<{code:string}>();
  return new Set(results.map(row=>row.code));
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user,"injection-plan","view");
    const d1=await ensureSchema();
    const capabilities=await workflowCapabilities(d1,user);
    const url = new URL(request.url);
    if (url.searchParams.has('suggestion')) {
      if (!capabilities.canShortage) return noStageAccess();
      await requireRolePermission(user,'material-needs','view');
      const date = url.searchParams.get('suggestion') || '';
      if (date.length > 20) return Response.json({error:'تاریخ هفتهٔ پیشنهادی معتبر نیست.'},{status:400});
      const parentPlanVisible = canReadMonthlyPlan(user);
      const context = await readWeeklyInjectionContext(d1,{date,...planningScopeFromUrl(url.search),parentPlanVisible});
      const current = await requireSessionUser(request);
      if (current.id!==user.id || canReadMonthlyPlan(current)!==parentPlanVisible) return noStageAccess();
      await requireRolePermission(current,'injection-plan','view');
      await requireRolePermission(current,'material-needs','view');
      if (!(await workflowCapabilities(d1,current)).canShortage) return noStageAccess();
      const visible = await visibleSuggestionWarehouses(d1,current);
      const {rows,held,...week} = buildWeeklyInjectionSuggestion(context);
      await weeklyInjectionRevisionFence(d1,context.snapshot).first();
      const withVisibleCoverage = <T extends {coverage:Coverage[]}>(row:T) => ({...row,coverage:presentCoverage(row.coverage,visible)});
      return Response.json({...week,revision:context.revision,rows:rows.map(withVisibleCoverage),held:held.map(withVisibleCoverage)},
        {headers:{'Cache-Control':'private, no-store'}});
    }
    const cursorText = url.searchParams.get("cursor");
    let cursor: [string, string] | null = null;
    if (cursorText) {
      try {
        const parsed: unknown = JSON.parse(cursorText);
        if (Array.isArray(parsed) && parsed.length === 2 && parsed.every(value => typeof value === "string" && value.length > 0 && value.length <= 100)) cursor = parsed as [string, string];
      } catch { /* Return a validation error below. */ }
      if (!cursor) return Response.json({error:"نشانی صفحهٔ برنامه‌ها نامعتبر است."},{status:400});
    }
    const requestedSize = Number(url.searchParams.get("pageSize") || 100);
    const pageSize = Number.isInteger(requestedSize) ? Math.max(20, Math.min(requestedSize, 200)) : 100;
    const filters = canSeeInjectionPlanningQueue(capabilities) ? [] : [injectionPublishedPlanFilter];
    const values: (string | number)[] = [];
    if (cursor) { filters.push("(created_at < ? OR (created_at = ? AND id < ?))"); values.push(cursor[0], cursor[0], cursor[1]); }
    const where = filters.length ? ` WHERE ${filters.join(" AND ")}` : "";
    const plans = await d1.prepare(`${selectFields}${where} ORDER BY created_at DESC, id DESC LIMIT ?`).bind(...values,pageSize+1).all<{id:string;createdAt:string}>();
    const visible = plans.results.slice(0,pageSize);
    const hasSuccessions=await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_plan_successions'").first();
    const versionLinks:{oldId:string;newId:string}[]=[];
    if(hasSuccessions)for(let offset=0;offset<visible.length;offset+=50){
      const ids=visible.slice(offset,offset+50).map(plan=>plan.id),slots=ids.map(()=>'?').join(',');
      const links=await d1.prepare(`SELECT old_program_id as oldId,new_program_id as newId FROM injection_plan_successions WHERE old_program_id IN (${slots}) OR new_program_id IN (${slots})`).bind(...ids,...ids).all<{oldId:string;newId:string}>();
      versionLinks.push(...links.results);
    }
    const versions=visible.map(plan=>({...plan,previousProgramId:versionLinks.find(link=>link.newId===plan.id)?.oldId||'',nextProgramId:versionLinks.find(link=>link.oldId===plan.id)?.newId||''}));
    const last = visible.at(-1);
    const nextCursor = plans.results.length > pageSize && last ? JSON.stringify([last.createdAt,last.id]) : null;
    return Response.json({plans:versions,nextCursor,capabilities},{headers:{'Cache-Control':'private, no-store'}});
  }
  catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if (error instanceof InjectionSupplyError) return error.status===409 ? staleSuggestion(error.message) : Response.json({error:error.message},{status:error.status});
    if (error instanceof Error && /PRODUCTION_RESERVATION_CONFLICT|INJECTION_PLAN_CONFLICT|malformed JSON/.test(error.message)) return staleSuggestion();
    const status=error instanceof Error&&error.message==='AUTH_REQUIRED'?401:error instanceof Error&&error.message==='ROLE_PERMISSION_DENIED'?403:500;
    console.error('INJECTION_PLAN_READ_FAILED',{status,kind:error instanceof Error?error.name:'unknown'});
    return Response.json({error:status===401?'ابتدا وارد حساب خود شوید.':status===403?'مجوز مشاهدهٔ برنامه تزریق ندارید.':'دریافت برنامه‌های تزریق انجام نشد؛ دوباره تلاش کنید.'},{status});
  }
}

// Saving returns the committed rows only; refreshing the history is a separate read.
export async function POST(request: Request) {
  const traceId=crypto.randomUUID(),started=Date.now();let phase='authenticate',action='';
  try {
    const user=await requireSessionUser(request),payload=await request.json() as Record<string,unknown>;
    const text=(key:string)=>String(payload[key]??'').trim();action=text('action')||'create';
    const creation=['create','create-batch'].includes(action),batchAction=['submit-batch','approve-batch'].includes(action);
    const transition=['submit','approve','start','complete'].includes(action)||batchAction;
    if(!creation&&!transition&&action!=='update'&&action!=='update-dates'&&action!=='cancel-draft')return Response.json({error:'عملیات نامعتبر است.'},{status:400});
    await requireRolePermission(user,'injection-plan',action.startsWith('approve')?'approve':['update','update-dates'].includes(action)?'edit':'record');
    const d1=await ensureSchema(),capabilities=await workflowCapabilities(d1,user);
    const canSubmit=(linked:boolean)=>linked?capabilities.canShortage:capabilities.canManual;
    const canEdit=(linked:boolean)=>linked?capabilities.canEditShortage:capabilities.canEditManual;
    const canReview=(linked:boolean)=>linked?capabilities.canReviewShortage:capabilities.canReview;
    if(creation&&!capabilities.canManual&&!capabilities.canShortage)return noStageAccess();
    const suggestion = suggestionSource(payload.suggestion);
    if (payload.suggestion !== undefined) {
      if (!suggestion || action!=='create-batch' || payload.saveDraft!==true)
        return Response.json({error:'پیشنهاد هفته فقط به‌صورت پیش‌نویس چندقطعه‌ای ذخیره می‌شود.'},{status:400});
      if (!capabilities.canShortage) return noStageAccess();
      await requireRolePermission(user,'injection-plan','view');
      await requireRolePermission(user,'material-needs','view');
    }
    if((action==='start'||action==='complete')&&!capabilities.canExecute)return noStageAccess();
    if(action==='update'||action==='update-dates'||action==='cancel-draft'||action.startsWith('submit')||action.startsWith('approve')){
      const linked=Boolean(await d1.prepare('SELECT 1 FROM injection_supply_links WHERE program_row_id=?').bind(text('id')).first());
      if(!(['update','update-dates'].includes(action)?canEdit(linked):action.startsWith('approve')?canReview(linked):canSubmit(linked)))return noStageAccess();
    }
    const executor=action==='start'||action==='complete'||action.startsWith('approve')?await injectionExecutorUserId(d1):null;
    const operation=await beginOperation(d1,request,user.id,`injection-plan:${action}`,payload);
    const reply=async(id:string,status=200)=>{
      const first=await d1.prepare(`${selectFields} WHERE id=?`).bind(id).first<Record<string,unknown>>();
      const rows=first?.batchId?(await d1.prepare(`${selectFields} WHERE batch_id=? ORDER BY batch_row_no,id`).bind(first.batchId).all<Record<string,unknown>>()).results:first?[first]:[];
      let capacity=injectionCapacity([],rows,Number(first?.availableMinutes)||0);
      if(action==='update'&&first&&await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_plan_successions'").first()&&await d1.prepare('SELECT 1 FROM injection_plan_successions WHERE new_program_id=?').bind(id).first()){
        const overlapping=(await d1.prepare(`${selectFields} WHERE id<>? AND machine_code=? AND start_date<=? AND end_date>=? AND status NOT IN ('draft','cancelled','superseded')`).bind(id,first.machineCode,first.endDate,first.startDate).all<Record<string,unknown>>()).results;
        capacity=injectionCapacity([first],overlapping,Number(first.availableMinutes)||0);
      }
      return Response.json({ok:true,plans:rows,batchId:first?.batchId||'',documentId:id,status:first?.status,capacity}, {status});
    };
    return await operation.run(async()=>{
      phase='validate';
      try {
      const audit=(id:string,before:unknown,after:unknown,summary:string)=>d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
        VALUES(?,'injection',?,'injection_weekly_plan',?,?,?,?,?,?)`).bind(`AUD-${crypto.randomUUID()}`,action,id,summary,JSON.stringify(before),JSON.stringify(after),user.id,user.displayName);
      // A successor is independent of its former batch; only its own ancestry is excluded.
      // Check within the same transaction that performs the write.
      const allocationGuard=(row:Record<string,unknown>,id='',separate=false)=>{
        const start=injectionPlanDate(row.startDate),end=injectionPlanDate(row.endDate);
        if(!start||!end||end<start)throw new InjectionSupplyError('تاریخ برنامه نامعتبر است؛ پیش از ادامه آن را اصلاح کنید.',409);
        return d1.prepare(`WITH RECURSIVE ancestors(id) AS (
        SELECT id FROM injection_weekly_plans WHERE id=?
        UNION SELECT s.old_program_id FROM injection_plan_successions s JOIN ancestors a ON s.new_program_id=a.id
      ), family(id) AS (
        SELECT id FROM ancestors
        UNION SELECT p.id FROM injection_weekly_plans p WHERE ?=0 AND p.batch_id<>'' AND p.batch_id=(SELECT batch_id FROM injection_weekly_plans WHERE id=?)
      ) SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM injection_weekly_plans p
        WHERE p.id NOT IN (SELECT id FROM family) AND p.status NOT IN ('draft','cancelled','superseded')
          AND replace(p.start_date,'-','/')<=CASE WHEN CAST(substr(p.start_date,1,4) AS INTEGER)>=1700 THEN ? ELSE ? END
          AND replace(p.end_date,'-','/')>=CASE WHEN CAST(substr(p.end_date,1,4) AS INTEGER)>=1700 THEN ? ELSE ? END
          AND (p.machine_code=? OR (p.mold_code<>'' AND p.mold_code IN (?,?)) OR (p.replacement_mold_code<>'' AND p.replacement_mold_code IN (?,?)))
      ) THEN 1 ELSE json('INJECTION_PLAN_CONFLICT') END`).bind(id,separate?1:0,id,parseReportDate(end).replaceAll('-','/'),end,parseReportDate(start).replaceAll('-','/'),start,row.machineCode,row.moldCode,row.replacementMoldCode||'',row.moldCode,row.replacementMoldCode||'');
      };
      if(action==='update-dates'){
        const id=text('id'),before=await d1.prepare(`${selectFields} WHERE id=?`).bind(id).first<Record<string,unknown>>();
        if(!before)return Response.json({error:'ردیف برنامه پیدا نشد.'},{status:404});
        if(!['approved','in_progress'].includes(String(before.status)))return Response.json({error:'فقط تاریخ برنامهٔ تأییدشده یا در حال اجرا قابل تغییر است.'},{status:409});
        if(!canEdit(Boolean(before.sourceOrderId))||(!capabilities.canManageOthers&&before.announcedByUserId!==user.id))return noStageAccess();
        const startDate=injectionPlanDate(payload.startDate),endDate=injectionPlanDate(payload.endDate);
        if(!startDate||!endDate||endDate<startDate)return Response.json({error:'بازهٔ تاریخ معتبر نیست؛ پایان باید برابر یا پس از شروع باشد.'},{status:400});
        if(!text('editComment'))return Response.json({error:'علت ویرایش الزامی است.'},{status:400});
        const statements=[allocationGuard({...before,startDate,endDate},id),d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_weekly_plans WHERE id=? AND status=? AND updated_at=? AND start_date=? AND end_date=?) THEN 1 ELSE json('INJECTION_PLAN_CONFLICT') END").bind(id,before.status,before.updatedAt,before.startDate,before.endDate),
          d1.prepare('UPDATE injection_weekly_plans SET start_date=?,end_date=?,updated_by_name=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(startDate,endDate,user.displayName,id),
          audit(id,{startDate:before.startDate,endDate:before.endDate,status:before.status},{startDate,endDate,status:before.status},`اصلاح تاریخ برنامه: ${text('editComment')}`)];
        phase='commit-update-dates';await operation.commit(statements,{id});return reply(id);
      }
      if(action==='cancel-draft'){
        const before=await d1.prepare(`${selectFields} WHERE id=?`).bind(text('id')).first<Record<string,unknown>>();
        if(!before||before.status!=='draft'||before.announcedByUserId!==user.id||text('editComment').length<5)return Response.json({error:'فقط پیش‌نویس خودتان با علت قابل لغو است.'},{status:409});
        const rows=before.batchId?(await d1.prepare(`${selectFields} WHERE batch_id=?`).bind(before.batchId).all<Record<string,unknown>>()).results:[before];
        if(rows.some(r=>r.status!=='draft'||r.announcedByUserId!==user.id))return Response.json({error:'وضعیت برنامه تغییر کرده است.'},{status:409});
        if(rows.some(r=>!canSubmit(Boolean(r.sourceOrderId))))return noStageAccess();
        await operation.commit(rows.flatMap(r=>[d1.prepare("UPDATE injection_weekly_plans SET status='cancelled',updated_by_name=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='draft'").bind(user.displayName,r.id),d1.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json('INJECTION_PLAN_CONFLICT') END"),audit(String(r.id),{status:'draft'},{status:'cancelled'},text('editComment'))]),{id:String(before.id)});return reply(String(before.id));
      }
      if(transition){
        if(action==='approve-batch')return Response.json({error:'تأیید یکجای چند قالب فعال نیست؛ هر قطعه را از دکمهٔ تأیید همان قالب جداگانه تأیید کنید.'},{status:409});
        const before=await d1.prepare(`${selectFields} WHERE id=?`).bind(text('id')).first<Record<string,unknown>>();
        if(!before)return Response.json({error:'برنامه پیدا نشد.'},{status:404});
        const baseAction=action.replace('-batch','');
        if(before.batchId&&action==='submit')return Response.json({error:'این ردیف عضو برنامهٔ چندقطعه‌ای است؛ کل برنامه را یکجا برای بررسی ارسال کنید. تأیید هر قالب جداگانه است.'},{status:409});
        if(batchAction&&!before.batchId)return Response.json({error:'برنامهٔ چندقطعه‌ای پیدا نشد.'},{status:400});
        const rows=batchAction?(await d1.prepare(`${selectFields} WHERE batch_id=? ORDER BY batch_row_no,id`).bind(before.batchId).all<Record<string,unknown>>()).results:[before];
        if(baseAction==='submit'&&rows.some(r=>!canSubmit(Boolean(r.sourceOrderId))||(!capabilities.canManageOthers&&r.announcedByUserId!==user.id)))return noStageAccess();
        const steps:Record<string,{from:string[];to:string}>={submit:{from:['draft'],to:'pending_approval'},approve:{from:['pending_approval','announced'],to:'approved'},start:{from:['approved'],to:'in_progress'},complete:{from:['in_progress'],to:'completed'}};
        const step=steps[baseAction];
        if(!rows.length||rows.some(r=>!step.from.includes(String(r.status))))return Response.json({error:'وضعیت برنامه تغییر کرده است؛ فهرست را تازه کنید.'},{status:409});
        if(baseAction==='approve'&&!executor)return Response.json({error:'حساب فعال آقای عارف‌نیا برای دریافت برنامه تعریف نشده است.'},{status:409});
        const reviewerId=await injectionReviewerUserId(d1);
        if(['submit','approve'].includes(baseAction)&&!reviewerId)return Response.json({error:'هیچ حساب فعالی در فهرست تأییدکنندگان برنامه تزریق موجود نیست.'},{status:409});
        const substitute=user.permissions?.some(row=>row.viewId==='injection-plan'&&'injectionReviewSubstitute' in row&&row.injectionReviewSubstitute);
        if(baseAction==='approve'&&substitute&&reviewerId!==user.id)return noStageAccess();
        const statements=rows.flatMap(r=>[
          d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_weekly_plans WHERE id=? AND status=? AND updated_at=? AND batch_id=? AND mold_code=?) THEN 1 ELSE json('INJECTION_PLAN_CONFLICT') END").bind(r.id,r.status,r.updatedAt,r.batchId||'',r.moldCode||''),
          d1.prepare('UPDATE injection_weekly_plans SET status=?,updated_by_name=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(step.to,user.displayName,r.id),
          audit(String(r.id),{status:r.status},{status:step.to,batchId:r.batchId},`وضعیت برنامه: ${r.status} → ${step.to}`),
        ]);
        if(['submit','approve','start'].includes(baseAction))statements.unshift(...rows.map(r=>allocationGuard(r,String(r.id))));
        const linked=rows.filter(r=>r.sourceOrderId);
        statements.unshift(...injectionSourceOrderGuards(d1,linked.map(r=>String(r.id))));
        if(baseAction==='approve'&&!canReview(Boolean(linked.length)))return noStageAccess();
        if(['submit','approve','start'].includes(baseAction)&&linked.length){const projection=await productionSupplyProjection(d1,{stockScope:'all-active'});const sourceLines=linked.map(r=>{const o=projection.orders.find(o=>o.id===r.sourceOrderId),line=o?.lines.find(l=>l.catalogItemId===r.sourceCatalogItemId);return{sourceOrderId:r.sourceOrderId,sourceCatalogItemId:r.sourceCatalogItemId,expectedBomRevisionId:r.sourceBomRevisionId,expectedShortage:line?.shortage,targetCount:r.targetCount,moldCode:r.moldCode,replacementMoldCode:r.replacementMoldCode,replacementTargetCount:r.replacementTargetCount};});statements.unshift(...await injectionSupplyStatements(d1,sourceLines,user,{excludeProgramIds:rows.map(r=>String(r.id))}));}
        const first=rows[0],partName=rows.map(r=>String(r.partName)).join('، ');
        statements.push(...assignmentStatements(d1,injectionStageNotices({action:baseAction,id:String(first.id),partName,creatorId:String(first.announcedByUserId),executorId:executor,reviewerId})));
        if(baseAction==='submit'||baseAction==='approve')statements.unshift(injectionReviewerGuard(d1,reviewerId));
        if(baseAction==='approve')statements.unshift(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM factory_users WHERE id=? AND is_active=1) THEN 1 ELSE json('INJECTION_PLAN_CONFLICT') END").bind(executor));
        phase='commit-program-and-notification';await operation.commit(statements,{id:String(first.id)});
        console.info('INJECTION_PLAN_SAVED',{traceId,action,rows:rows.length,elapsedMs:Date.now()-started});
        return reply(String(first.id));
      }
      const common={weekLabel:text('weekLabel'),machineCode:text('machineCode'),startDate:text('startDate'),endDate:text('endDate'),availableHours:payload.availableHours};
      let input:Record<string,unknown>[];
      try{
        if(action==='create-batch'){
          if(!Array.isArray(payload.lines)||!payload.lines.length||payload.lines.length>50)throw Error('از یک تا پنجاه ردیف قطعه ثبت کنید.');
          const masters=(await d1.prepare("SELECT category,code,name FROM master_definitions WHERE is_active=1 AND category IN ('machine','mold','material','color')").all<{category:string;code:string;name:string}>()).results;
          if(!masters.some(m=>m.category==='machine'&&m.name===common.machineCode))throw Error('دستگاه فعال را از فهرست انتخاب کنید.');
          input=payload.lines.map((raw:unknown,index:number)=>{
            if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error(`اطلاعات ردیف ${index+1} معتبر نیست.`);
            const line=raw as Record<string,unknown>,mold=masters.find(m=>m.category==='mold'&&m.code===line.moldCode);
            if(!mold)throw Error('قالب فعال هر قطعه را از فهرست انتخاب کنید.');
            if(!masters.some(m=>m.category==='material'&&m.name===line.materialName))throw Error('مادهٔ معتبر هر قطعه را انتخاب کنید.');
            if(line.colorName&&!masters.some(m=>m.category==='color'&&m.name===line.colorName))throw Error('رنگ معتبر هر قطعه را انتخاب کنید.');
            if(line.startDate==null||line.endDate==null)throw Error(`ردیف ${index+1}: تاریخ شروع و پایان هر قطعه باید جداگانه ارسال شود؛ اگر فرم قدیمی باز است، صفحهٔ برنامه تزریق را تازه کنید.`);
            try{return normalizeInjectionInput({...line,...common,startDate:line.startDate,endDate:line.endDate,productName:mold.name,partName:mold.name});}
            catch(e){throw Error(`ردیف ${index+1}: ${e instanceof Error?e.message:'اطلاعات معتبر نیست.'}`);}
          });
        }else input=[normalizeInjectionInput(payload)];
      }catch(e){return Response.json({error:e instanceof Error?e.message:'اطلاعات برنامه معتبر نیست.'},{status:400});}
      if(action==='update'){
        const id=text('id'),before=await d1.prepare(`${selectFields} WHERE id=?`).bind(id).first<Record<string,unknown>>();
        if(!before)return Response.json({error:'ردیف برنامه پیدا نشد.'},{status:404});
        if(!['draft','pending_approval','announced','approved','in_progress'].includes(String(before.status)))return Response.json({error:'این برنامه قابل ویرایش نیست.'},{status:409});
        if(!canEdit(Boolean(before.sourceOrderId))||(!capabilities.canManageOthers&&before.announcedByUserId!==user.id))return noStageAccess();
        if(before.sourceOrderId&&!capabilities.canEditManual&&['pending_approval','announced'].includes(String(before.status)))return Response.json({error:'ویرایش این برنامهٔ کسری فقط در وضعیت پیش‌نویس مجاز است.'},{status:409});
        if(!text('editComment'))return Response.json({error:'علت ویرایش الزامی است.'},{status:400});
        const p=input[0];
        const changesIdentity=['approved','in_progress'].includes(String(before.status))&&['moldCode','partName','productName','machineCode','materialName','colorName','replacementMoldCode','replacementTargetCount','replacementMaterialName','replacementColorName'].some(key=>String(p[key]||'')!==String(before[key]||''));
        if(changesIdentity){
          if(payload.confirmRemaining!==true)return Response.json({error:'برای بستن برنامه با تعداد تزریق‌شده و لغو تعداد باقی‌مانده، تأیید الزامی است.'},{status:409});
          const blocked=await planMaterialBlockers(d1,id);
          if(blocked.length)return Response.json({error:'بستن برنامه متوقف شد. مقدار تحویل‌نشدهٔ درخواست‌های زیر را در «درخواست روزانه مواد تزریق» تعیین تکلیف کنید.',materialBlockers:blocked},{status:409});
          const actual=await d1.prepare(`SELECT COALESCE(SUM(COALESCE(w.accepted_count,0)),0) as injected FROM workflow_records w LEFT JOIN injection_material_program_links ml ON ml.request_id=w.injection_material_request_id LEFT JOIN injection_workflow_program_links wl ON wl.workflow_record_id=w.id WHERE w.form_type='injection' AND w.result<>'cancelled' AND COALESCE(wl.program_row_id,ml.program_row_id)=?`).bind(id).first<{injected:number}>();
          const injected=Number(actual?.injected||0),cancelledRemaining=Math.max(0,Number(before.targetCount||0)-injected);
          const statements:D1PreparedStatement[]=[
            planMaterialCloseGuard(d1,id),
            d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_weekly_plans WHERE id=? AND status=? AND updated_at=? AND week_label=? AND product_name=? AND target_count=? AND machine_code=? AND replacement_mold_code=? AND replacement_target_count=? AND replacement_material_name=? AND replacement_color_name=? AND mold_code=? AND part_name=? AND start_date=? AND end_date=? AND material_name=? AND color_name=? AND protocol_notes=? AND notes=? AND plan_id=? AND batch_id=? AND batch_row_no=? AND estimated_minutes=? AND available_minutes=? AND announced_by_user_id=? AND announced_by_name=?) THEN 1 ELSE json('INJECTION_PLAN_CONFLICT') END").bind(id,before.status,before.updatedAt,before.weekLabel,before.productName,before.targetCount,before.machineCode,before.replacementMoldCode,before.replacementTargetCount,before.replacementMaterialName,before.replacementColorName,before.moldCode,before.partName,before.startDate,before.endDate,before.materialName,before.colorName,before.protocolNotes,before.notes,before.planId,before.batchId,before.batchRowNo,before.estimatedMinutes,before.availableMinutes,before.announcedByUserId,before.announcedByName),
            d1.prepare("UPDATE injection_weekly_plans SET status='completed',updated_by_name=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status=?").bind(user.displayName,id,before.status),
            d1.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json('INJECTION_PLAN_CONFLICT') END"),
            audit(id,before,{...before,status:'completed',injectedQuantity:injected,cancelledRemaining,closedWithoutSuccessor:true,identityChangeRequested:{moldCode:p.moldCode,partName:p.partName,productName:p.productName,machineCode:p.machineCode,materialName:p.materialName,colorName:p.colorName}},`بستن برنامه با تعداد تزریق‌شده و لغو باقی‌مانده: ${text('editComment')}`),
          ];
          if(before.sourceOrderId)statements.unshift(...injectionSourceOrderGuards(d1,[id]));
          phase='commit-close-identity';await operation.commit(statements,{id});const response=await reply(id),result=await response.json();return Response.json({...result,remainingCancelled:true,injectedQuantity:injected,cancelledRemaining});
        }
        if(before.batchId&&p.machineCode!==before.machineCode)return Response.json({error:'دستگاه مشترک برنامه از ویرایش یک ردیف تغییر نمی‌کند؛ برنامهٔ جدید ثبت کنید.'},{status:409});
        const statements=[...(before.status==='draft'?[]:[allocationGuard(p,id)]),d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_weekly_plans WHERE id=? AND status=? AND updated_at=? AND week_label=? AND product_name=? AND target_count=? AND machine_code=? AND replacement_mold_code=? AND replacement_target_count=? AND replacement_material_name=? AND replacement_color_name=? AND mold_code=? AND part_name=? AND start_date=? AND end_date=? AND material_name=? AND color_name=? AND protocol_notes=? AND notes=?) THEN 1 ELSE json('INJECTION_PLAN_CONFLICT') END").bind(id,before.status,before.updatedAt,before.weekLabel,before.productName,before.targetCount,before.machineCode,before.replacementMoldCode,before.replacementTargetCount,before.replacementMaterialName,before.replacementColorName,before.moldCode,before.partName,before.startDate,before.endDate,before.materialName,before.colorName,before.protocolNotes,before.notes),
          d1.prepare(`UPDATE injection_weekly_plans SET week_label=?,product_name=?,target_count=?,machine_code=?,replacement_mold_code=?,replacement_target_count=?,replacement_material_name=?,replacement_color_name=?,mold_code=?,part_name=?,start_date=?,end_date=?,material_name=?,color_name=?,protocol_notes=?,notes=?,updated_by_name=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
            .bind(p.weekLabel,p.productName,p.targetCount,p.machineCode,p.replacementMoldCode||'',p.replacementTargetCount||0,p.replacementMaterialName||'',p.replacementColorName||'',p.moldCode,p.partName,p.startDate,p.endDate,p.materialName||'',p.colorName||'',p.protocolNotes||'',p.notes||'',user.displayName,id),
          audit(id,before,p,`اصلاح برنامه: ${text('editComment')}`)];
        if(before.sourceOrderId){const projection=await productionSupplyProjection(d1,{stockScope:'all-active'}),o=projection.orders.find(o=>o.id===before.sourceOrderId),line=o?.lines.find(l=>l.catalogItemId===before.sourceCatalogItemId);const mold=await d1.prepare("SELECT name FROM master_definitions WHERE category='mold' AND code=? AND is_active=1").bind(p.moldCode).first<{name:string}>();if(!mold||p.partName!==mold.name||p.productName!==mold.name)return Response.json({error:'نام قطعه باید از قالب فعال خوانده شود.'},{status:400});statements.unshift(...await injectionSupplyStatements(d1,[{sourceOrderId:before.sourceOrderId,sourceCatalogItemId:before.sourceCatalogItemId,expectedBomRevisionId:before.sourceBomRevisionId,expectedShortage:line?.shortage,targetCount:p.targetCount,moldCode:p.moldCode,replacementMoldCode:p.replacementMoldCode,replacementTargetCount:p.replacementTargetCount}],user,{excludeProgramIds:[id]}));}
        phase='commit-update';await operation.commit(statements,{id});return reply(id);
      }
      const saveDraft=payload.saveDraft===true;
      if(action!=='create-batch'&&input.some(p=>p.sourceOrderId))return Response.json({error:'پیش‌نویسِ کسری را از فرم چندقطعه‌ای ثبت کنید.'},{status:400});
      const linkedInput=input.some(p=>p.sourceOrderId);
      if(!canSubmit(linkedInput))return noStageAccess();
      if(linkedInput&&!saveDraft&&!capabilities.canManual)return Response.json({error:'برنامهٔ کسری را ابتدا به‌صورت پیش‌نویس ذخیره کنید.'},{status:400});
      let suggestionFence: D1PreparedStatement | undefined;
      if (suggestion) {
        if (input.some(row=>!row.sourceOrderId || !row.sourceCatalogItemId || row.replacementMoldCode || row.planId))
          return Response.json({error:'پیشنهاد فقط برای ردیف مستقیم کسری و بدون قالب جایگزین ذخیره می‌شود.'},{status:400});
        const context = await readWeeklyInjectionContext(d1,{...suggestion,parentPlanVisible:canReadMonthlyPlan(user)});
        if (context.revision !== suggestion.revision) return staleSuggestion();
        try {
          const validated = validateWeeklyInjectionSelection(context,input.map(row=>({
            sourceOrderId:String(row.sourceOrderId),sourceCatalogItemId:String(row.sourceCatalogItemId),
            expectedBomRevisionId:String(row.expectedBomRevisionId),expectedShortage:Number(row.expectedShortage),
            startDate:String(row.startDate),endDate:String(row.endDate),machineCode:String(row.machineCode),
            moldCode:String(row.moldCode),targetCount:Number(row.targetCount),
          })));
          const availableMinutes = context.week.days.filter(day=>!context.commitments.some(row=>row.machineCode===common.machineCode
            && row.startDate<=day.date && row.endDate>=day.date)).reduce((total,day)=>total+day.availableMinutes,0);
          input = validated.map(row=>({...row,weekLabel:common.weekLabel,partName:row.moldName,productName:row.moldName,availableMinutes}));
        } catch (error) {
          if (!(error instanceof Error)) throw error;
          return Response.json({error:error.message,code:'INJECTION_SUGGESTION_INVALID'},{status:409});
        }
        suggestionFence = weeklyInjectionRevisionFence(d1,context.snapshot);
      }
      const reviewerId=saveDraft?null:await injectionReviewerUserId(d1);
      if(!saveDraft&&!reviewerId)return Response.json({error:'هیچ حساب فعالی در فهرست تأییدکنندگان برنامه تزریق موجود نیست.'},{status:409});
      const batchId=action==='create-batch'?`IWB-${crypto.randomUUID()}`:'',ids=input.map((_,i)=>`IWP-${crypto.randomUUID()}-${String(i+1).padStart(3,'0')}`);
      const rangeStart=input.map(p=>String(p.startDate)).sort()[0],rangeEnd=input.map(p=>String(p.endDate)).sort().at(-1)!;
      const existing=(await d1.prepare(`${selectFields} WHERE machine_code=? AND start_date<=? AND end_date>=? AND status NOT IN ('draft','cancelled','superseded')`).bind(input[0].machineCode,rangeEnd,rangeStart).all<Record<string,unknown>>()).results;
      const capacity=injectionCapacity(input,suggestion?[]:existing,Number(input[0].availableMinutes));
      const statements=input.map((p,i)=>d1.prepare(`INSERT INTO injection_weekly_plans (id,week_label,plan_id,product_name,target_count,machine_code,replacement_mold_code,replacement_target_count,replacement_material_name,replacement_color_name,mold_code,part_name,start_date,end_date,material_name,color_name,protocol_notes,status,notes,announced_by_user_id,announced_by_name,batch_id,batch_row_no,estimated_minutes,available_minutes)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(ids[i],p.weekLabel,p.planId||'',p.productName,p.targetCount,p.machineCode,p.replacementMoldCode||'',p.replacementTargetCount||0,p.replacementMaterialName||'',p.replacementColorName||'',p.moldCode,p.partName,p.startDate,p.endDate,p.materialName||'',p.colorName||'',p.protocolNotes||'',saveDraft?'draft':'pending_approval',p.notes||'',user.id,user.displayName,batchId,i+1,p.estimatedMinutes||0,p.availableMinutes||0));
      if(!saveDraft)statements.unshift(...input.map(p=>allocationGuard(p)));
      if(input.some(p=>p.sourceOrderId)){if(input.some(p=>!p.sourceOrderId||!p.sourceCatalogItemId))return Response.json({error:'همه ردیف‌های این پیش‌نویس باید مرجع کسری داشته باشند.'},{status:400});const sourceStatements=await injectionSupplyStatements(d1,input,user,{programIds:ids});
        // Guards precede all program writes. Link INSERTs reference the program rows.
        // D1 statements do not expose SQL, so split by the helper's fixed pairs.
        const guards=sourceStatements.filter((_,i)=>i%2===0),inserts=sourceStatements.filter((_,i)=>i%2===1);statements.unshift(...guards);statements.push(...inserts);}
      statements.push(audit(ids[0],null,{batchId,ids,capacity,reviewerId},saveDraft?'ثبت پیش‌نویس برنامهٔ تزریق':'ثبت برنامهٔ تزریق و ارسال برای تأیید'));
      statements.push(...assignmentStatements(d1,saveDraft?[]:injectionStageNotices({action:'submit',id:ids[0],reviewerId,partName:input.map(p=>String(p.partName)).join('، ')})));
      if(!saveDraft)statements.unshift(injectionReviewerGuard(d1,reviewerId));
      if(suggestionFence)statements.unshift(suggestionFence);
      phase='commit-program-and-notification';await operation.commit(statements,{id:ids[0]});
      console.info('INJECTION_PLAN_SAVED',{traceId,action,rows:input.length,elapsedMs:Date.now()-started});
      const response=await reply(ids[0],201),data=await response.json();return Response.json({...data,capacity},{status:201});
      } catch(e) {
      if(e instanceof Error&&/INJECTION_PLAN_MATERIAL_CONFLICT|malformed JSON/.test(e.message)&&phase==='commit-close-identity'){
        const blockers=await planMaterialBlockers(d1,text('id'));
        if(blockers.length)return Response.json({error:'درخواست مواد هم‌زمان تغییر کرد. مقدار تحویل‌نشدهٔ درخواست‌های زیر را در «درخواست روزانه مواد تزریق» تعیین تکلیف کنید.',materialBlockers:blockers},{status:409});
      }
      if(suggestion && ((e instanceof InjectionSupplyError && e.status===409) || (e instanceof Error && /INJECTION_PLAN_CONFLICT|INJECTION_SUPPLY_CONFLICT|PRODUCTION_RESERVATION|malformed JSON/.test(e.message)))) return staleSuggestion(e instanceof InjectionSupplyError ? e.message : undefined);
      if(e instanceof InjectionSupplyError)return Response.json({error:e.message},{status:e.status});if(e instanceof Error&&/INJECTION_PLAN_CONFLICT|INJECTION_SUPPLY_CONFLICT|PRODUCTION_RESERVATION|malformed JSON/.test(e.message))return Response.json({error:'ممکن است دستگاه یا قالب در این بازه در برنامهٔ دیگری باشد یا اطلاعات هم‌زمان تغییر کرده باشد؛ برنامه‌ها را بررسی و فهرست را تازه کنید.'},{status:409});throw e;}
    },async result=>{
      if(creation||action==='update'||action==='update-dates'||action==='cancel-draft'||action.startsWith('submit')||action.startsWith('approve')){
        const first=await d1.prepare(`${selectFields} WHERE id=?`).bind(result.id).first<Record<string,unknown>>();
        const includeBatch=action==='create-batch'||batchAction||action==='cancel-draft';
        const rows=includeBatch&&first?.batchId?(await d1.prepare(`${selectFields} WHERE batch_id=?`).bind(first.batchId).all<Record<string,unknown>>()).results:first?[first]:[];
        const allowed=(row:Record<string,unknown>)=>{
          const linked=Boolean(row.sourceOrderId),owner=row.announcedByUserId===user.id;
          if(creation)return canSubmit(linked);
          if(action.startsWith('approve'))return canReview(linked);
          if(action==='cancel-draft')return canSubmit(linked)&&owner;
          return (['update','update-dates'].includes(action)?canEdit(linked):canSubmit(linked))&&(owner||capabilities.canManageOthers);
        };
        if(!rows.length||rows.some(row=>!allowed(row)))return noStageAccess();
      }
      return reply(result.id);
    });
  } catch(error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if(error instanceof InjectionSupplyError)return Response.json({error:error.message},{status:error.status});
    const known=operationErrorResponse(error);if(known)return known;
    console.error('INJECTION_PLAN_FAILED',{traceId,action,phase,elapsedMs:Date.now()-started,kind:error instanceof Error?error.name:'unknown',category:error instanceof Error&&/no such table|no such column/.test(error.message)?'SCHEMA_NOT_READY':error instanceof Error&&/constraint|SQLITE|D1_ERROR/i.test(error.message)?'DATABASE_ERROR':'REQUEST_ERROR'});
    const message=error instanceof Error?error.message:'';
    const status=message==='AUTH_REQUIRED'?401:message==='ROLE_PERMISSION_DENIED'?403:/INJECTION_PLAN_CONFLICT|INJECTION_SUPPLY_CONFLICT|PRODUCTION_RESERVATION|malformed JSON/.test(message)?409:500;
    return Response.json({error:status===401?'ابتدا وارد حساب خود شوید.':status===403?'مجوز این مرحله را ندارید.':status===409?'برنامه هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.':`ثبت برنامه تزریق کامل نشد؛ نتیجهٔ ثبت قبلی را بررسی کنید. شناسه پیگیری: ${traceId}`},{status});
  }
}
