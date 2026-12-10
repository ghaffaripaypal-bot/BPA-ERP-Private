import {readInjectionChangeovers} from '../../db/injection-changeover.mjs';
import {todayInTehran} from './factory-integrity.mjs';
import {findInjectionWorkbookReference} from './injection-mold-workbook-reference.mjs';
import {readInjectionMaterialEstimates} from './injection-material-estimate.mjs';
import {readInjectionEligibility} from './injection-mold-catalog.mjs';
import {injectionPlanDate} from './injection-plan-input.mjs';
import {InjectionSupplyError, readInjectionSupplyCoverage} from './injection-supply.mjs';
import {hasOverlappingMoldClaim, injectionDemandKey, isConfirmedInjectionCommitment, isInjectionMoldClaim, weeklyInjectionDays, weeklyMountedInjectionPairs} from './injection-weekly-suggest.mjs';
import {matchesPlanningScope} from './planning-workspace.mjs';
import {latinDigits} from './production-period.mjs';
import {productionSupplyProjection, reservationStock} from './production-supply.mjs';

const activeDefinitions = "SELECT id,category,code,name FROM master_definitions WHERE is_active=1 AND category IN ('machine','mold','material','color') ORDER BY id";
const revisionQuery = `SELECT
  (SELECT revision FROM production_supply_revision WHERE id=1) supply,
  (SELECT revision FROM operation_revision WHERE id=1) operation,
  (SELECT COUNT(*) FROM injection_changeover_times) changeovers,
  (SELECT COUNT(*) FROM injection_weight_standards) weights,
  (SELECT json_group_array(json_array(id,category,code,name)) FROM (${activeDefinitions})) definitions`;

class SuggestionConflict extends InjectionSupplyError {
  constructor() { super('اطلاعات موجودی، برنامه یا زمان تعویض تغییر کرده است. پیشنهاد هفته را تازه کنید.'); }
}

export function weeklyInjectionRevisionFence(db, snapshot) {
  return db.prepare(`SELECT CASE WHEN supply=? AND operation=? AND changeovers=? AND weights=? AND definitions=?
    THEN 1 ELSE json('INJECTION_PLAN_CONFLICT') END FROM (${revisionQuery})`)
    .bind(snapshot.supply,snapshot.operation,snapshot.changeovers,snapshot.weights,snapshot.definitions);
}

function aliases(definitions) {
  const names = new Map();
  for (const machine of definitions.filter(row => row.category === 'machine')) {
    for (const value of [machine.name, machine.code]) {
      const key = latinDigits(value).trim();
      const matches = names.get(key) || new Set();
      matches.add(machine.name);
      names.set(key, matches);
    }
  }
  const duplicates = new Set(definitions.filter(row => row.category === 'machine' &&
    definitions.filter(other => other.category === 'machine' && other.name === row.name).length > 1).map(row => row.name));
  return input => {
    const matches = names.get(latinDigits(input).trim());
    return matches?.size === 1 && !duplicates.has([...matches][0]) ? [...matches][0] : '';
  };
}

const knownEndTime = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value || '');

function latestMolds(rows) {
  const devices = new Map();
  for (const row of rows) {
    if (!row.machineCode || !row.date) continue;
    const records = devices.get(row.machineCode) || [];
    if (!records.length || row.date >= records[0].date) {
      devices.set(row.machineCode, records.length && row.date === records[0].date ? [...records, row] : [row]);
    }
  }
  const result = [];
  for (const [machineCode, records] of devices) {
    const molds = new Set(records.flatMap(row => [row.moldCode, row.replacementMoldCode].filter(Boolean)));
    const latest = records.every(row => knownEndTime(row.endTime)) ? records.map(row => row.endTime).sort().at(-1) : '';
    const latestRows = latest ? records.filter(row => row.endTime === latest) : records;
    const latestCodes = latest ? new Set(latestRows.map(row => row.moldCode)) : molds;
    if (latestCodes.size === 1 && latestRows.every(row => row.moldCode)) {
      result.push({machineCode,moldCode:[...latestCodes][0],date:records[0].date,endTime:latest});
    }
  }
  // A later observation of the same physical mold elsewhere invalidates an
  // older mounted assumption, even when the other device has since changed mold.
  return result.filter(mount => !rows.some(row => row.machineCode!==mount.machineCode
    && (row.moldCode===mount.moldCode || row.replacementMoldCode===mount.moldCode)
    && (row.date>mount.date || row.date===mount.date
      && (!mount.endTime || !knownEndTime(row.endTime) || row.endTime>=mount.endTime))));
}

function openingMolds(history,bookings,week,today) {
  const firstAvailable=week.days.find(day=>day.availableMinutes>0)?.date || week.weekStart;
  const preceding=bookings.filter(row=>row.endDate>today && row.endDate<firstAvailable);
  const forecasts=preceding.map(row=>{
    const known=isConfirmedInjectionCommitment(row.status) && !hasOverlappingMoldClaim(bookings,row);
    return {...row,date:row.endDate,moldCode:known?row.moldCode:'',replacementMoldCode:known?row.replacementMoldCode:''};
  });
  const elapsed=bookings.filter(row=>row.endDate<=today && (isInjectionMoldClaim(row.status)||row.status==='completed'));
  // A meaningful claim can invalidate an older mount even when the booking
  // cannot establish its own later mount.
  const claims=elapsed.concat(preceding.filter(row=>isInjectionMoldClaim(row.status)));
  return latestMolds([...history,...forecasts]).filter(mount=>!claims.some(row=>{
    if (row.endDate<mount.date) return false;
    if (row.machineCode!==mount.machineCode) return row.moldCode===mount.moldCode || row.replacementMoldCode===mount.moldCode;
    return row.moldCode!==mount.moldCode
      || Boolean(row.replacementMoldCode && row.replacementMoldCode!==mount.moldCode);
  }));
}

function rateForObservation(row, itemCode) {
  if (!row.cycleSeconds || row.cycleSeconds <= 0 || !(row.materialKg > 0) || !(row.goodCount > 0)) return null;
  let consumption;
  try { consumption = JSON.parse(row.details || '{}').injection?.consumption; } catch { return null; }
  const recorded = consumption?.version === 1;
  const standard = findInjectionWorkbookReference(itemCode,row.moldCode,row.partId);
  const cavities = recorded ? consumption.cavities : standard?.cavities;
  if (!Number.isSafeInteger(cavities) || cavities <= 0 || !Number.isSafeInteger(row.totalCount)
    || !Number.isSafeInteger(row.goodCount) || row.totalCount < row.goodCount || row.totalCount % cavities !== 0) return null;
  const shots = row.totalCount / cavities;
  if (recorded && consumption.shots !== shots) return null;
  return {
    machineCode: row.machineCode, moldCode: row.moldCode, cavities, cycleSeconds: row.cycleSeconds,
    goodPerShot: row.goodCount / shots, kgPerShot: row.materialKg / shots,
    colorName: row.colorName, evidenceDate: row.date,
  };
}

function comparableRates(history, activeMaterials, activeColors, demand, material, molds) {
  const rates = [];
  if (activeMaterials.filter(row => row.name === material.materialName).length !== 1) return rates;
  const seen = new Set();
  for (const row of history) {
    if (row.partId !== demand.sourceCatalogItemId || row.materialId !== material.materialId
        || row.materialName !== material.materialName || (row.colorName && activeColors.filter(color => color.name === row.colorName).length !== 1)) continue;
    const mold = molds.find(mold => mold.code === row.moldCode);
    if (!mold) continue;
    const key = JSON.stringify([row.machineCode,row.moldCode]);
    if (seen.has(key)) continue;
    const rate = rateForObservation(row, demand.itemCode);
    if (!rate) continue;
    seen.add(key);
    rates.push({...rate,moldName:mold.name});
  }
  return rates;
}

async function readCommitments(db, week, resolveMachine, normalizeDate) {
  /** @type {{results:{machineCode:string,moldCode:string,replacementMoldCode:string,startDate:string,endDate:string,status:string}[]}} */
  const {results} = await db.prepare(`SELECT machine_code AS machineCode,mold_code AS moldCode,
    replacement_mold_code AS replacementMoldCode,start_date AS startDate,end_date AS endDate,status
    FROM injection_weekly_plans WHERE status NOT IN ('cancelled','superseded') ORDER BY id`).all();
  return results.map(row => ({
    ...row, machineCode: resolveMachine(row.machineCode), startDate: normalizeDate(row.startDate), endDate: normalizeDate(row.endDate),
  })).filter(row => row.startDate && row.endDate && row.startDate<=row.endDate && row.startDate<=week.weekEnd);
}

async function readObservations(db, resolveMachine, normalizeDate, today) {
  const {results} = await db.prepare(`SELECT w.machine_code machineCode,w.mold_code moldCode,w.work_date workDate,
    w.end_time endTime,w.created_at createdAt,w.cycle_seconds cycleSeconds,w.total_count totalCount,
    w.accepted_count goodCount,w.material_kg materialKg,w.material_name materialName,COALESCE(w.color_name,'') colorName,
    r.catalog_item_id partId,i.catalog_item_id materialId,d.details_json details
    FROM workflow_records w
    LEFT JOIN injection_output_receipts r ON r.workflow_record_id=w.id
    LEFT JOIN injection_material_requests q ON q.id=w.injection_material_request_id
    LEFT JOIN inventory_items i ON i.id=q.material_item_id
    LEFT JOIN record_operation_details d ON d.record_id=w.id AND d.record_type='production'
    WHERE w.form_type='injection' AND w.result<>'cancelled' AND w.total_count>0 ORDER BY w.created_at DESC,w.id DESC`).all();
  return results.map(row => ({...row,machineCode:resolveMachine(row.machineCode),date:normalizeDate(row.workDate)}))
    .filter(row => row.machineCode && row.date && row.date <= today)
    .sort((a,b) => b.date.localeCompare(a.date) || b.endTime.localeCompare(a.endTime) || b.createdAt.localeCompare(a.createdAt));
}

/** @param {{date:string,month?:string,product?:string,today?:string,parentPlanVisible?:boolean}} scope */
export async function readWeeklyInjectionContext(db, {date,month='',product='',today=todayInTehran(),parentPlanVisible=false}) {
  let week;
  try { week = weeklyInjectionDays(date,today); } catch (error) { throw new InjectionSupplyError(error.message,400); }
  const snapshot = await db.prepare(revisionQuery).first();
  if (!snapshot || !Number.isSafeInteger(snapshot.supply) || !Number.isSafeInteger(snapshot.operation)) throw new SuggestionConflict();
  const definitions = JSON.parse(snapshot.definitions).map(([id,category,code,name]) => ({id,category,code,name}));
  const resolveMachine = aliases(definitions);
  const dates = new Map();
  const normalizeDate = date => {
    if (!dates.has(date)) dates.set(date,injectionPlanDate(date));
    return dates.get(date);
  };
  const [projection, eligibility, standards, bookings, history, planMonths] = await Promise.all([
    productionSupplyProjection(db,{stockScope:'all-active',explainCoverage:true}),
    readInjectionEligibility(db), readInjectionChangeovers(db), readCommitments(db,week,resolveMachine,normalizeDate), readObservations(db,resolveMachine,normalizeDate,today),
    parentPlanVisible ? db.prepare("SELECT id,plan_month month FROM production_plans").all() : Promise.resolve({results:[]}),
  ]);
  const commitments=bookings.filter(row=>row.endDate>=today);
  const mounted=openingMolds(history,bookings,week,today);
  const sameMounted=weeklyMountedInjectionPairs({week,mounted,standards,commitments});
  const materialRate=rate=>sameMounted.get(rate.machineCode)?.has(rate.moldCode)
    || standards.some(standard=>standard.machineCode===rate.machineCode && standard.moldCode===rate.moldCode);
  const historyByPart = new Map();
  for (const row of history) {
    if (!row.partId) continue;
    if (!historyByPart.has(row.partId)) historyByPart.set(row.partId,[]);
    historyByPart.get(row.partId).push(row);
  }
  const activeMaterials = definitions.filter(row => row.category === 'material');
  const activeColors = definitions.filter(row => row.category === 'color');
  const ratesByInput = new Map();
  const ratesFor = (partId,material) => {
    const key = JSON.stringify([partId,material.materialId,material.materialName]);
    const part = eligibility.get(partId);
    if (!ratesByInput.has(key)) ratesByInput.set(key,comparableRates(historyByPart.get(partId)||[],
      activeMaterials,activeColors,{sourceCatalogItemId:partId,itemCode:part.catalogCode},material,part.molds));
    return ratesByInput.get(key);
  };
  const materialEstimates = await readInjectionMaterialEstimates(db,projection,eligibility,reservationStock,{
    warehouseCode:'WH-RAW',
    requiredKgForDemand:(demand,material,netKg)=>ratesFor(demand.partId,material).filter(materialRate).reduce((kg,rate)=>
      Math.max(kg,Math.ceil(demand.shortage/rate.goodPerShot-1e-8)*rate.kgPerShot),netKg),
  });
  const estimates = new Map(materialEstimates.map(row => [injectionDemandKey({sourceOrderId:row.orderId,sourceCatalogItemId:row.partId}),row]));
  const months = new Map(planMonths.results.map(row => [row.id,row.month]));
  const demands = [];
  for (const order of projection.orders) {
    if (!matchesPlanningScope(order,{month,product},months)) continue;
    for (const line of order.lines) {
      const eligible = eligibility.get(line.catalogItemId);
      if (line.shortage <= 0 || !eligible || eligible.status === 'unmapped' || line.unit !== 'عدد') continue;
      const demand = {
        sourceOrderId:order.id, sourceCatalogItemId:line.catalogItemId,
        expectedBomRevisionId:order.bomRevisionId, expectedShortage:line.shortage,
        orderCode:order.orderCode, partName:line.itemName, itemCode:line.itemCode, requiredCount:line.required,
        coverage:line.coverage || [], availableCount:null, materialBudgetKg:null, rates:[],
      };
      if (eligible.status !== 'eligible') {
        demands.push({...demand,reasonCode:'mold-unavailable'});
        continue;
      }
      if (line.stockUncertain || order.unresolvedPreproduction) {
        demands.push({...demand,reasonCode:'stock-unknown'});
        continue;
      }
      let coverage;
      try { coverage=await readInjectionSupplyCoverage(db,order,line); } catch (error) {
        if (!(error instanceof InjectionSupplyError)) throw error;
        demands.push({...demand,reasonCode:'stock-unknown'});
        continue;
      }
      const availableCount=Math.floor(coverage.available);
      if (!availableCount) continue;
      const material = estimates.get(injectionDemandKey(demand));
      const rates = material?.materialId ? ratesFor(demand.sourceCatalogItemId,material) : [];
      const observedUnitMass = rates.filter(materialRate).reduce((max,rate) => Math.max(max,rate.kgPerShot/rate.goodPerShot),0);
      const materialKnown = Number.isFinite(material?.shortageKg) && material.shortageKg !== null && Number.isFinite(material.requiredKg);
      // Allocation order belongs to the shared estimator. Keep a conservative
      // allowance for other program coverage instead of spending it again.
      const materialBudgetKg = materialKnown ? Math.max(0,material.requiredKg-material.shortageKg
        - coverage.planned*Math.max(observedUnitMass,material.requiredKg/line.shortage)) : null;
      demands.push({...demand,availableCount,coveredByPlans:coverage.planned,materialBudgetKg,rates,materialName:material?.materialName || ''});
    }
  }
  if (JSON.stringify(await db.prepare(revisionQuery).first()) !== JSON.stringify(snapshot)) throw new SuggestionConflict();
  const context = {week,demands,mounted,standards,commitments};
  // The browser token tracks relevant inputs. The transaction fence separately
  // compares all source revisions read for this exact calculation.
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([context,month,product])));
  const revision = [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
  return {...context,revision,snapshot};
}
