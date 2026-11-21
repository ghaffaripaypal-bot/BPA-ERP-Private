export function ncrReinspectionDisposition({overall, existingRejectedQty, receivedQty}) {
  if (overall !== 'pass') {
    return {status:'reopened', rejectedQty: Number(existingRejectedQty) || 0, closed:false, clearFollowup:false};
  }
  const remaining = Math.max(0, Number(existingRejectedQty) - Number(receivedQty));
  if (remaining > 0) return {status:'awaiting_disposition', rejectedQty:remaining, closed:false, clearFollowup:true};
  return {status:'closed_released', rejectedQty:0, closed:true, clearFollowup:false};
}