export function advanceRevision(row) {
  return JSON.stringify(['id','personnelId','personnelName','requestDate','amount','installmentCount','installmentAmount','firstDeductionPeriod','status','notes','updatedAt'].map(key=>row[key]));
}
