export const planningViews: readonly ['plan', 'material-needs', 'work-orders', 'progress', 'ppc'];
export type PlanningView = typeof planningViews[number];
export type PlanningScope = {product: string; month: string};
export type PlanningRow = {productName?: string; planMonth?: string; planId?: string; workDate?: string};
export function planningEntry(canView: (view: PlanningView) => boolean): PlanningView | undefined;
export function planningScopeFromUrl(query: string): PlanningScope;
export function withPlanningScope(query: string, scope: PlanningScope): string;
export function matchesPlanningScope(row: PlanningRow, scope: PlanningScope, months?: ReadonlyMap<string,string>): boolean;
export function planningOptions(rows: PlanningRow[], months?: ReadonlyMap<string,string>): {products:string[];months:string[]};
