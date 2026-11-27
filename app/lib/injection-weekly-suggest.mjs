import {addIsoDays, isoToJalali, jalaliToIso} from './task-dates.mjs';

const dayMinutes = 540; // 07:00–17:00, with 60 minutes of daily stoppage.
const maxRowsPerMachine = 50; // One device is saved through the existing batch form.
const pairKey = (left, right) => JSON.stringify([left, right]);
export const injectionDemandKey = row => pairKey(row.sourceOrderId, row.sourceCatalogItemId);
export const isConfirmedInjectionCommitment = status => status==='approved' || status==='in_progress';
export const isInjectionMoldClaim = status => status==='announced' || isConfirmedInjectionCommitment(status);

function claimsMold(row,mold) {
  return isInjectionMoldClaim(row.status) && (row.moldCode===mold || row.replacementMoldCode===mold);
}

export function hasOverlappingMoldClaim(bookings,booking,mold=booking.moldCode) {
  return Boolean(mold) && bookings.some(other=>other.machineCode!==booking.machineCode &&
    other.startDate<=booking.endDate && other.endDate>=booking.startDate && claimsMold(other,mold));
}
const precision = value => Math.round(value * 1e9) / 1e9;
const floor = value => Math.floor(value + 1e-8);

export function weeklyInjectionDays(date, today) {
  const iso = jalaliToIso(date);
  if (!iso) throw new Error('تاریخ هفتهٔ پیشنهادی معتبر نیست.');
  const weekday = new Date(iso + 'T12:00:00Z').getUTCDay();
  const first = addIsoDays(iso, -((weekday + 1) % 7));
  const days = Array.from({length: 5}, (_, offset) => {
    const date = isoToJalali(addIsoDays(first, offset));
    return {date, availableMinutes: date > today ? dayMinutes : 0};
  });
  return {weekStart: days[0].date, weekEnd: isoToJalali(addIsoDays(first, 6)), days};
}

function newSchedule({week, commitments, mounted, standards}) {
  return {
    week, commitments,
    mounted: new Map(mounted.map(row => [row.machineCode, row.moldCode])),
    standards: new Map(standards.map(row => [pairKey(row.machineCode, row.moldCode), row])),
    minutes: new Map(), moldUses: new Map(), counts: new Map(),
  };
}

function startOfDay(schedule, day) {
  const open = schedule.commitments.filter(row => row.startDate <= day.date && row.endDate >= day.date);
  const busyMachines = new Set(open.map(row => row.machineCode));
  const molds = new Set(open.flatMap(row => [row.moldCode, row.replacementMoldCode].filter(Boolean)));
  return {date: day.date, availableMinutes: day.availableMinutes, busyMachines, molds, open};
}

function endOfDay(schedule, day) {
  if (!day.availableMinutes) return;
  for (const [machine,mold] of schedule.mounted) {
    if (day.open.some(row=>row.machineCode!==machine && claimsMold(row,mold))) schedule.mounted.delete(machine);
  }
  const ends = schedule.commitments.filter(row => row.endDate === day.date);
  for (const machine of day.busyMachines) {
    const finished = ends.filter(row => row.machineCode === machine);
    const molds = new Set(finished.flatMap(row => [row.moldCode, row.replacementMoldCode].filter(Boolean)));
    const [mold] = molds;
    const shared = finished.some(row=>hasOverlappingMoldClaim(schedule.commitments,row,mold));
    if (molds.size===1 && !shared && finished.every(row=>row.moldCode && isConfirmedInjectionCommitment(row.status))) {
      setMounted(schedule,machine,mold);
    } else schedule.mounted.delete(machine);
  }
}

function setMounted(schedule, machine, mold) {
  for (const [machineCode, moldCode] of schedule.mounted) {
    if (machineCode !== machine && moldCode === mold) schedule.mounted.delete(machineCode);
  }
  schedule.mounted.set(machine,mold);
}

function mountedElsewhere(schedule,machine,mold) {
  return [...schedule.mounted].some(([device,installed])=>device!==machine && installed===mold);
}

function openSlot(schedule,day,machine,mold) {
  const use = schedule.moldUses.get(pairKey(mold,day.date));
  return day.availableMinutes>0 && !day.busyMachines.has(machine) && !day.molds.has(mold)
    && (!use || use===machine) && (schedule.counts.get(machine)||0)<maxRowsPerMachine;
}

function sameMountedSlot(schedule,day,machine,mold) {
  return schedule.mounted.get(machine)===mold && openSlot(schedule,day,machine,mold) && !mountedElsewhere(schedule,machine,mold);
}

// An unprofiled pair only affects shared material planning if an existing
// mount, carried through confirmed bookings, gives it an available day.
export function weeklyMountedInjectionPairs(context) {
  const schedule=newSchedule(context),pairs=new Map();
  for (const plannedDay of schedule.week.days) {
    const day=startOfDay(schedule,plannedDay);
    for (const [machine,mold] of schedule.mounted) {
      if (!sameMountedSlot(schedule,day,machine,mold)) continue;
      const molds=pairs.get(machine)||new Set();
      molds.add(mold);
      pairs.set(machine,molds);
    }
    endOfDay(schedule,day);
  }
  return pairs;
}

function slot(schedule, day, demand, rate) {
  const key = pairKey(rate.machineCode, day.date);
  const previous = schedule.mounted.get(rate.machineCode);
  if (!openSlot(schedule,day,rate.machineCode,rate.moldCode)) return null;
  if (!previous) {
    demand.missingMount = true;
    return null;
  }
  if (mountedElsewhere(schedule,rate.machineCode,rate.moldCode)) {
    demand.moldOnOtherDevice = true;
    return null;
  }
  let setupMinutes=0;
  if (previous!==rate.moldCode) {
    const remove=schedule.standards.get(pairKey(rate.machineCode,previous))?.removeMinutes;
    const install=schedule.standards.get(pairKey(rate.machineCode,rate.moldCode))?.setupMinutes;
    if (!Number.isSafeInteger(remove) || remove<0 || !Number.isSafeInteger(install) || install<0) {
      demand.missingChangeover=true;
      return null;
    }
    setupMinutes=remove+install;
  }
  if (!Number.isSafeInteger(setupMinutes) || !(rate.cycleSeconds>0) || !(rate.goodPerShot>0) || !(rate.kgPerShot>0)) return null;
  const usableMinutes = day.availableMinutes - (schedule.minutes.get(key) || 0) - setupMinutes;
  const timeShots = floor(usableMinutes * 60 / rate.cycleSeconds);
  if (timeShots <= 0) return null;
  const materialShots = floor(demand.materialLeft / rate.kgPerShot);
  const maxCount = floor(Math.min(timeShots, materialShots) * rate.goodPerShot);
  return {key, setupMinutes, maxCount, materialLimited: materialShots < timeShots};
}

function place(schedule, day, demand, rate, position, targetCount) {
  const shots = Math.ceil(targetCount / rate.goodPerShot - 1e-8);
  const elapsed = Math.ceil(position.setupMinutes + shots * rate.cycleSeconds / 60 - 1e-8);
  const materialKg = precision(shots * rate.kgPerShot);
  const options = demand.rates.filter(({machineCode,moldCode})=>schedule.standards.has(pairKey(machineCode,moldCode))
    || sameMountedSlot(schedule,day,machineCode,moldCode)).map(({machineCode,moldCode})=>({machineCode,moldCode}));
  schedule.minutes.set(position.key, (schedule.minutes.get(position.key) || 0) + elapsed);
  schedule.counts.set(rate.machineCode, (schedule.counts.get(rate.machineCode) || 0) + 1);
  schedule.moldUses.set(pairKey(rate.moldCode, day.date), rate.machineCode);
  setMounted(schedule,rate.machineCode,rate.moldCode);
  demand.left -= targetCount;
  demand.materialLeft = precision(Math.max(0, demand.materialLeft - materialKg));
  return {
    sourceOrderId: demand.sourceOrderId, sourceCatalogItemId: demand.sourceCatalogItemId,
    orderCode: demand.orderCode, partName: demand.partName,
    expectedBomRevisionId: demand.expectedBomRevisionId, expectedShortage: demand.expectedShortage,
    coverage: demand.coverage, requiredCount: demand.requiredCount, coveredByPlans: demand.coveredByPlans,
    machineCode: rate.machineCode, moldCode: rate.moldCode, moldName: rate.moldName,
    startDate: day.date, endDate: day.date, targetCount,
    cycleSeconds: rate.cycleSeconds, cavities: rate.cavities, evidenceDate: rate.evidenceDate,
    estimatedMinutes: elapsed, setupMinutes: position.setupMinutes,
    materialKg, materialName: demand.materialName, colorName: rate.colorName,
    options,
  };
}

function remaining(demand) {
  return {
    ...demand, left: demand.availableCount, materialLeft: demand.materialBudgetKg,
    materialLimited: false, missingMount: false, missingChangeover: false, moldOnOtherDevice: false,
  };
}

const reasons = {
  'mold-unavailable': 'قالب فعال و تطبیق‌یافته برای این قطعه موجود نیست.',
  'stock-unknown': 'کسری قطعه یا پوشش پیش‌تولید نیاز به بررسی دارد.',
  'material-unknown': 'مرجع مصرف یا موجودی آزاد مادهٔ اصلی قطعی نیست.',
  'material-shortage': 'موجودی تخصیص‌یافتهٔ مادهٔ اصلی برای کل کسری کافی نیست.',
  'rate-unknown': 'برای ترکیب قطعه، قالب و دستگاه سابقهٔ معتبر سیکل، حفره و مصرف وجود ندارد.',
  'initial-mold-unknown': 'آخرین قالب نصب‌شدهٔ دستگاه قطعی نیست. آخرین ثبت تزریق یا برنامهٔ قطعی دستگاه را بررسی کنید.',
  'mold-on-other-device': 'قالب روی دستگاه دیگری است. جابه‌جایی آن باید در برنامهٔ دستگاه‌ها تعیین تکلیف شود.',
  'changeover-unknown': 'زمان بازکردن قالب قبلی یا نصب قالب بعدی برای همین دستگاه ثبت نشده است.',
  capacity: 'در این هفته وقت آزاد دستگاه یا قالب قابل‌استفاده کافی نیست.',
};

function holdReason(demand) {
  if (demand.reasonCode) return demand.reasonCode;
  if (demand.materialLeft == null) return 'material-unknown';
  if (!demand.rates.length) return 'rate-unknown';
  if (demand.materialLimited || demand.rates.every(rate => demand.materialLeft < rate.kgPerShot - 1e-8)) return 'material-shortage';
  if (demand.missingMount) return 'initial-mold-unknown';
  if (demand.moldOnOtherDevice) return 'mold-on-other-device';
  if (demand.missingChangeover) return 'changeover-unknown';
  return 'capacity';
}

export function buildWeeklyInjectionSuggestion(context) {
  const schedule = newSchedule(context);
  const demands = context.demands.map(remaining);
  const rows = [];
  for (const plannedDay of schedule.week.days) {
    const day = startOfDay(schedule, plannedDay);
    for (const demand of demands) {
      if (demand.reasonCode || demand.left <= 0 || demand.materialLeft == null) continue;
      // The demand list already follows the production allocation priority.
      // Prefer an already-mounted mold on a day, then the shorter setup.
      const choices = demand.rates.map(rate => ({rate, position: slot(schedule, day, demand, rate)}))
        .filter(choice => choice.position)
        .sort((a, b) => a.position.setupMinutes - b.position.setupMinutes || b.position.maxCount - a.position.maxCount
          || a.rate.machineCode.localeCompare(b.rate.machineCode) || a.rate.moldCode.localeCompare(b.rate.moldCode));
      for (const {rate} of choices) {
        if (!demand.left) break;
        const position = slot(schedule, day, demand, rate);
        if (!position) continue;
        const targetCount = Math.min(demand.left, position.maxCount);
        demand.materialLimited ||= position.materialLimited && targetCount < demand.left;
        if (targetCount > 0) rows.push(place(schedule, day, demand, rate, position, targetCount));
      }
    }
    endOfDay(schedule, day);
  }
  return {
    ...schedule.week, rows,
    held: demands.filter(demand => demand.left > 0 || demand.reasonCode).map(demand => {
      const reasonCode = holdReason(demand);
      return {
        orderCode: demand.orderCode, partName: demand.partName, quantity: demand.left,
        coverage: reasonCode==='stock-unknown'?[]:demand.coverage, requiredCount: demand.requiredCount, coveredByPlans: demand.coveredByPlans,
        reasonCode, reason: reasons[reasonCode],
      };
    }),
  };
}

export function validateWeeklyInjectionSelection(context, selections) {
  if (!selections.length || selections.length > maxRowsPerMachine) throw new Error('برای یک دستگاه از یک تا پنجاه ردیف انتخاب کنید.');
  const schedule = newSchedule(context);
  const demands = new Map(context.demands.map(demand => [injectionDemandKey(demand), remaining(demand)]));
  const days = new Set(schedule.week.days.filter(day => day.availableMinutes).map(day => day.date));
  if (selections.some(row => row.startDate !== row.endDate || !days.has(row.startDate))) throw new Error('روز هر ردیف باید در روزهای کاریِ باقی‌ماندهٔ هفته باشد.');
  const selected = [];
  for (const plannedDay of schedule.week.days) {
    const day = startOfDay(schedule, plannedDay);
    for (const row of selections.filter(row => row.startDate === day.date)) {
      const demand = demands.get(injectionDemandKey(row));
      if (!demand || demand.reasonCode || demand.materialLeft == null || !Number.isSafeInteger(row.targetCount)
        || row.targetCount <= 0 || row.targetCount > demand.left) throw new Error('تعداد انتخاب‌شده از کسری قطعیِ باقیمانده بیشتر است یا دادهٔ آن تغییر کرده است.');
      if (demand.expectedBomRevisionId !== row.expectedBomRevisionId || demand.expectedShortage !== row.expectedShortage) throw new Error('کسری یا نسخهٔ BOM تغییر کرده است. پیشنهاد را تازه کنید.');
      const rate = demand.rates.find(rate => rate.machineCode === row.machineCode && rate.moldCode === row.moldCode);
      if (!rate) throw new Error('ترکیب دستگاه و قالب برای این قطعه مبنای معتبر ندارد.');
      const position = slot(schedule, day, demand, rate);
      if (!position || row.targetCount > position.maxCount) throw new Error('تعداد یا روز انتخاب‌شده با ظرفیت آزاد دستگاه، قالب یا مواد سازگار نیست.');
      selected.push(place(schedule, day, demand, rate, position, row.targetCount));
    }
    endOfDay(schedule, day);
  }
  return selected;
}
