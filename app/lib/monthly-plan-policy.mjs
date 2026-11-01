// Parent monthly plans are confidential regardless of configurable role grants.
export function canReadMonthlyPlan(user) {
  return ['usr-milad-zamani', 'usr-abdoli'].includes(user?.id);
}
export function canManageMonthlyPlan(user) {
  return user?.id === 'usr-milad-zamani';
}
export function monthlyPlanPermission(user, action = 'view') {
  return action === 'view' ? canReadMonthlyPlan(user) : canManageMonthlyPlan(user);
}
