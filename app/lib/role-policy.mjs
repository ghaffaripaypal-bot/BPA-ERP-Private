// Approved factory boundary: production supervisors execute orders; planning
// remains with PPC. Apply this constraint before configurable permissions.
const executionRoles = new Set(["سرپرست تولید", "سرپرست مونتاژ", "کمک‌سرپرست تولید", "کمک سرپرست تولید"]);
const planningViews = new Set(["ppc", "plan", "progress", "production-dossier", "material-needs"]);
export function roleAllowsView(roleTitle, viewId) {
  return !(executionRoles.has(String(roleTitle).trim()) && planningViews.has(viewId));
}
