import {getRuntimeD1,runtimeSchemaErrorMessage,RUNTIME_SCHEMA_MISSING} from '../../db/runtime-schema';
import {requireSessionUser,requireRolePermission,isProductionPlanner} from '../../db/auth';
import {canReadMonthlyPlan} from '../lib/monthly-plan-policy.mjs';
import {todayInTehran} from '../lib/factory-integrity.mjs';
import {captureProductionPlanShortageState,readProductionOrderShortagePreview,readProductionPlanShortages,readSelectedProductionPlanShortages} from '../lib/production-plan-shortages.mjs';

export type MonthlyShortageSelection = { planCode: string; month?: never } | { month: string; planCode?: never };
type MonthlyShortagePlan = {
  planCode: string | null;
  batchCode: string | null;
  month: string;
  productName: string;
  targetCount: number | null;
  complete: boolean;
  documentedOnly: boolean;
  shortageItems: number;
  uncertainItems: number;
  reasons: { code: string; label: string }[];
};

export type MonthlyShortageSummary = {
  totalPlans: number;
  incompletePlans: number;
  truncated: boolean;
  plans: MonthlyShortagePlan[];
};

export type PreproductionStageStatus =
  | 'full_coverage'
  | 'partial_cascade'
  | 'cascade_to_child'
  | 'build_from_raw'
  | 'no_new_need'
  | 'uncertain';

type PreproductionIssue = { stageName: string; reference: string; itemName: string; reason: string };

export type PreproductionRawPart = {
  itemName: string;
  itemCode: string;
  unit: string;
  source: 'injection' | 'external' | 'unknown';
  required: number | null;
  usable: number | null;
  shortage: number | null;
};

const finiteQuantity = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

function calculationIssues(value: unknown): PreproductionIssue[] {
  return Array.isArray(value) ? value.filter(issue => issue && typeof issue === 'object').map(issue => ({
    stageName: String(issue.stageName || ''),
    reference: String(issue.reference || ''),
    itemName: String(issue.itemName || ''),
    reason: String(issue.reason || ''),
  })) : [];
}

function rawParts(value: unknown): PreproductionRawPart[] {
  return Array.isArray(value) ? value.filter(part => part && typeof part === 'object').map(part => ({
    itemName: String(part.itemName || ''),
    itemCode: String(part.itemCode || ''),
    unit: String(part.unit || ''),
    source: part.source === 'injection' || part.source === 'external' ? part.source : 'unknown',
    required: finiteQuantity(part.required),
    usable: finiteQuantity(part.usable),
    shortage: finiteQuantity(part.shortage),
  })) : [];
}

export type PreproductionStageRow = {
  stageKey: string;
  stageName: string;
  parentStageKey: string | null;
  parentStageName: string | null;
  depth: number;
  multiplier: number;
  effectiveMultiplier: number;
  unit: string;
  lotCount: number;
  lotQty: number;
  baselineQty: number;
  onHandQty: number;
  availableQty: number;
  grossNeed: number;
  stageNeed: number;
  ownReservedQty?: number;
  readyQty?: number | null;
  buildableQty?: number | null;
  unfilledQty?: number | null;
  rawParts?: PreproductionRawPart[];
  calculationIssues?: PreproductionIssue[];
  coveredQty: number | null;
  remainingToBuild: number | null;
  hasChildren: boolean;
  uncertain: boolean;
  status: PreproductionStageStatus;
};

export type PreproductionBranch = {
  branchKey: string;
  branchTitle: string;
  shortTitle: string;
  tone: 'primary' | 'steel';
  multiplier: number;
  totalNeed: number;
  unit: string;
  coveredTotal: number | null;
  remainingRawBuild: number | null;
  uncertain: boolean;
  stages: PreproductionStageRow[];
};

export type PreproductionOtherStock = {
  stageKey: string;
  stageName: string;
  unit: string;
  lotCount: number;
  lotQty: number;
  baselineQty: number;
  onHandQty: number;
  category: 'ready_packaging' | 'other_variant';
  shortTag: string;
  reason: string;
};

export type PreproductionSummary = {
  stageCount: number;
  stockedStageCount: number;
  coveredStageCount: number;
  totalCoveredUnits: number | null;
  totalRemainingRawUnits: number | null;
  branchCoverageBreakdown: Array<{
    branchKey: string;
    shortTitle: string;
    covered: number;
    remainingRawBuild: number;
    totalNeed: number;
  }>;
};

export type PreproductionDetail = {
  productName: string;
  targetCount: number;
  rootNames: string[];
  calculationIssues?: PreproductionIssue[];
  ambiguous: boolean;
  uncertain: boolean;
  summary: PreproductionSummary;
  branches: PreproductionBranch[];
  otherAssemblyStock: PreproductionOtherStock[];
};

function sanitizePreproduction(value: unknown): PreproductionDetail | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const rawSummary = (raw.summary && typeof raw.summary === 'object' ? raw.summary : {}) as Record<string, unknown>;
  const branches: PreproductionBranch[] = Array.isArray(raw.branches)
    ? raw.branches.map((entry): PreproductionBranch => {
        const b = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
        const stages: PreproductionStageRow[] = Array.isArray(b.stages)
          ? b.stages.map((row): PreproductionStageRow => {
              const s = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>;
              return {
                stageKey: String(s.stageKey || ''),
                stageName: String(s.stageName || ''),
                parentStageKey: typeof s.parentStageKey === 'string' ? s.parentStageKey : null,
                parentStageName: typeof s.parentStageName === 'string' ? s.parentStageName : null,
                depth: Number(s.depth || 0),
                multiplier: Number(s.multiplier || 1),
                effectiveMultiplier: Number(s.effectiveMultiplier || 1),
                unit: String(s.unit || ''),
                lotCount: Number(s.lotCount || 0),
                lotQty: Number(s.lotQty || 0),
                baselineQty: Number(s.baselineQty || 0),
                onHandQty: Number(s.onHandQty || 0),
                availableQty: Number(s.availableQty || 0),
                grossNeed: Number(s.grossNeed || 0),
                stageNeed: Number(s.stageNeed || 0),
                ownReservedQty: finiteQuantity(s.ownReservedQty) ?? 0,
                readyQty: finiteQuantity(s.readyQty),
                buildableQty: finiteQuantity(s.buildableQty),
                unfilledQty: finiteQuantity(s.unfilledQty),
                rawParts: rawParts(s.rawParts),
                calculationIssues: calculationIssues(s.calculationIssues),
                coveredQty: typeof s.coveredQty === 'number' ? s.coveredQty : null,
                remainingToBuild: typeof s.remainingToBuild === 'number' ? s.remainingToBuild : null,
                hasChildren: Boolean(s.hasChildren),
                uncertain: Boolean(s.uncertain),
                status: (typeof s.status === 'string' ? s.status : 'uncertain') as PreproductionStageStatus,
              };
            })
          : [];
        return {
          branchKey: String(b.branchKey || ''),
          branchTitle: String(b.branchTitle || ''),
          shortTitle: String(b.shortTitle || ''),
          tone: b.tone === 'steel' ? 'steel' : 'primary',
          multiplier: Number(b.multiplier || 1),
          totalNeed: Number(b.totalNeed || 0),
          unit: String(b.unit || ''),
          coveredTotal: typeof b.coveredTotal === 'number' ? b.coveredTotal : null,
          remainingRawBuild: typeof b.remainingRawBuild === 'number' ? b.remainingRawBuild : null,
          uncertain: Boolean(b.uncertain),
          stages,
        };
      })
    : [];
  const otherAssemblyStock: PreproductionOtherStock[] = Array.isArray(raw.otherAssemblyStock)
    ? raw.otherAssemblyStock.map((entry): PreproductionOtherStock => {
        const o = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
        return {
          stageKey: String(o.stageKey || ''),
          stageName: String(o.stageName || ''),
          unit: String(o.unit || ''),
          lotCount: Number(o.lotCount || 0),
          lotQty: Number(o.lotQty || 0),
          baselineQty: Number(o.baselineQty || 0),
          onHandQty: Number(o.onHandQty || 0),
          category: o.category === 'ready_packaging' ? 'ready_packaging' : 'other_variant',
          shortTag: String(o.shortTag || ''),
          reason: String(o.reason || ''),
        };
      })
    : [];
  const ambiguous = Boolean(raw.ambiguous);
  const review = calculationIssues(raw.calculationIssues);
  if (!ambiguous && !branches.length && !otherAssemblyStock.length && !review.length) return undefined;
  return {
    productName: String(raw.productName || ''),
    targetCount: Number(raw.targetCount || 0),
    rootNames: Array.isArray(raw.rootNames) ? raw.rootNames.map(name => String(name || '')) : [],
    ambiguous,
    calculationIssues: review,
    uncertain: Boolean(raw.uncertain),
    summary: {
      stageCount: Number(rawSummary.stageCount || 0),
      stockedStageCount: Number(rawSummary.stockedStageCount || 0),
      coveredStageCount: Number(rawSummary.coveredStageCount || 0),
      totalCoveredUnits: typeof rawSummary.totalCoveredUnits === 'number' ? rawSummary.totalCoveredUnits : null,
      totalRemainingRawUnits: typeof rawSummary.totalRemainingRawUnits === 'number' ? rawSummary.totalRemainingRawUnits : null,
      branchCoverageBreakdown: Array.isArray(rawSummary.branchCoverageBreakdown)
        ? rawSummary.branchCoverageBreakdown.map(entry => {
            const b = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
            return {
              branchKey: String(b.branchKey || ''),
              shortTitle: String(b.shortTitle || ''),
              covered: Number(b.covered || 0),
              remainingRawBuild: Number(b.remainingRawBuild || 0),
              totalNeed: Number(b.totalNeed || 0),
            };
          })
        : [],
    },
    branches,
    otherAssemblyStock,
  };
}

// Both callers use the original endpoint authorization and data revision checks.
export async function productionPlanShortageResponse(request:Request,selection?:MonthlyShortageSelection){
 try{
  const user=await requireSessionUser(request);
  if(!canReadMonthlyPlan(user))return Response.json({error:'دسترسی برنامهٔ ماهانه فعال نیست.'},{status:403});
  await requireRolePermission(user,'plan','view');
  await requireRolePermission(user,'material-needs','view');
  const db=getRuntimeD1(),today=todayInTehran();
  const query=new URL(request.url).searchParams;
  const previewKeys=['previewPlanId','previewBomRevisionId','previewTargetCount'];
  const preview=!selection&&previewKeys.some(key=>query.has(key));
  const [planId,bomRevisionId,quantity]=previewKeys.map(key=>query.get(key)||'');
  if(preview){
   if(!isProductionPlanner(user))return Response.json({error:'پیش‌نمایش ابلاغ برای نقش شما فعال نیست.'},{status:403});
   await requireRolePermission(user,'work-orders','record');
   if(previewKeys.some(key=>query.getAll(key).length!==1)||!planId||!bomRevisionId||planId.length>120||bomRevisionId.length>120||!/^[1-9][0-9]{0,15}$/.test(quantity)){
    return Response.json({error:'برنامه، نسخهٔ BOM و تعداد معتبر برای پیش‌نمایش لازم است.'},{status:400});
   }
  }
  // Material-needs permission permits factory aggregate, not individual stock,
  // warehouse or lot records. The projection only returns documented totals.
  const verifyPlanIdentity=Boolean(selection);
  const before=await captureProductionPlanShortageState(db,verifyPlanIdentity);
  if(!Number.isInteger(before?.revision)||!Number.isInteger(before?.operationRevision))
   return Response.json({error:'مبنای موجودی قابل تأیید نیست؛ دوباره تلاش کنید.'},{status:409});
  let data: Record<string, unknown>;
  if (preview) {
   const { preproduction: rawPreproduction, ...scenario } = await readProductionOrderShortagePreview(db, { planId, bomRevisionId, targetCount: Number(quantity) });
   const preproduction = sanitizePreproduction(rawPreproduction);
   data = { scenario: { ...scenario, ...(preproduction ? { preproduction } : {}) } };
  } else if (selection) {
   data = { summary: await readSelectedProductionPlanShortages(db, selection) };
  } else {
   const shortages = await readProductionPlanShortages(db);
   data = {
    ...shortages,
    plans: shortages.plans.map(({ preproduction: rawPreproduction, ...plan }) => {
     const preproduction = sanitizePreproduction(rawPreproduction);
     return { ...plan, ...(preproduction ? { preproduction } : {}) };
    }),
   };
  }
  // Re-resolve the session and role grants after the long calculation, including
  // the additional issuance grant for preview. Warehouse ACLs confer no new
  // movement authority and are not a condition for aggregate visibility.
  const current=await requireSessionUser(request);
  if(current.id!==user.id||current.roleTitle!==user.roleTitle||!canReadMonthlyPlan(current))return Response.json({error:'دسترسی برنامه تغییر کرده است.'},{status:403});
  await requireRolePermission(current,'plan','view');await requireRolePermission(current,'material-needs','view');
  if(preview){if(!isProductionPlanner(current))return Response.json({error:'پیش‌نمایش ابلاغ برای نقش شما فعال نیست.'},{status:403});await requireRolePermission(current,'work-orders','record');}
  if(JSON.stringify(await captureProductionPlanShortageState(db,verifyPlanIdentity))!==JSON.stringify(before))return Response.json({error:'مبنای محاسبه هم‌زمان تغییر کرد؛ دوباره تلاش کنید.'},{status:409});
  return Response.json({...data,today,scopeComplete:true},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
  const message=error instanceof Error?error.message:'';
  const status=(error as {status?:number})?.status;
  if(status===400||status===409)return Response.json({error:message},{status});
  if(message==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401});
  if(/^(?:ROLE_)?PERMISSION_DENIED$/.test(message))return Response.json({error:'مجوز مشاهدهٔ برنامه و کسری مواد فعال نیست.'},{status:403});
  const detail=runtimeSchemaErrorMessage(error,'محاسبهٔ کسری قطعات برنامه دریافت نشد.');
  return Response.json({error:detail},{status:detail.includes(RUNTIME_SCHEMA_MISSING)?503:500});
 }
}
