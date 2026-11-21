export function hasIndividualStandard(record){
  const activity=record.activityType??record.activity_type;
  const helpers=record.helpers||[];
  const max=Number((record.performanceMaxPerHour??record.performance_max_per_hour)||0);
  return activity!=='support' && helpers.length===0 && max>0;
}

export function performanceReviewState(record){
  return hasIndividualStandard(record) ? (record.performanceState||record.performance_state||'pending_supervisor') : 'not_applicable';
}

export function performanceIneligibilityReason(record){
  const activity=record.activityType??record.activity_type;
  if(activity==='support')return 'support';
  if((record.helpers||[]).length)return 'team';
  if(!(Number((record.performanceMaxPerHour??record.performance_max_per_hour)||0)>0))return 'no_standard';
  return null;
}

export function performanceIneligibilityLabel(reason){
  return {support:'فعالیت جانبی؛ بدون ارزیابی تولید',team:'ثبت گروهی؛ بدون ارزیابی فردی',no_standard:'بدون استاندارد ساعتی'}[reason]||'';
}

export function nextPerformanceState({activityType,helperCount,maxPerHour}){
  return activityType!=='support' && !(Number(helperCount)>0) && Number(maxPerHour)>0 ? 'pending_supervisor' : 'not_applicable';
}
