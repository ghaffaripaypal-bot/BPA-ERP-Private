export function hasIndividualStandard(record){
  const activity=record.activityType??record.activity_type;
  const helpers=record.helpers||[];
  const max=Number(record.performanceMaxPerHour??record.performance_max_per_hour);
  const min=Number(record.performanceMinPerHour??record.performance_min_per_hour??max);
  return activity!=='support' && helpers.length===0 && Number.isFinite(max) && min>0 && max>=min;
}

export function performanceReviewState(record){
  return hasIndividualStandard(record) ? (record.performanceState||record.performance_state||'pending_supervisor') : 'not_applicable';
}

export function performanceIneligibilityReason(record){
  const activity=record.activityType??record.activity_type;
  if(activity==='support')return 'support';
  if((record.helpers||[]).length)return 'team';
  if(!hasIndividualStandard(record))return 'no_standard';
  return null;
}

export function performanceIneligibilityLabel(reason){
  return {support:'فعالیت جانبی؛ بدون ارزیابی تولید',team:'ثبت گروهی؛ بدون ارزیابی فردی',no_standard:'بدون استاندارد ساعتی'}[reason]||'';
}

export function nextPerformanceState({activityType,helperCount,maxPerHour,minPerHour=maxPerHour}){
  return !(Number(helperCount)>0) && hasIndividualStandard({activityType,performanceMinPerHour:minPerHour,performanceMaxPerHour:maxPerHour}) ? 'pending_supervisor' : 'not_applicable';
}
