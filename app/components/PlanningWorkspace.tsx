"use client";

import {createContext, useCallback, useContext, useMemo, useState, type ReactNode} from 'react';
import {planningOptions, planningViews, type PlanningRow, type PlanningScope, type PlanningView} from '../lib/planning-workspace.mjs';
import {jalaliMonths} from '../lib/production-period.mjs';
import '../planning-workspace.css';

const sections: Record<PlanningView, string> = {
  plan: 'برنامه',
  'material-needs': 'کسری مواد',
  'work-orders': 'ابلاغ',
  progress: 'پیشرفت',
  ppc: 'ابزارهای برنامه‌ریزی',
};
const monthTitle = new Intl.NumberFormat('fa-IR', {useGrouping:false});

type PlanningContextValue = {
  scope: PlanningScope;
  months: ReadonlyMap<string,string>;
  available: readonly PlanningView[];
  navigate: (view: PlanningView) => void;
  collectOrders: (orders: PlanningRow[]) => void;
};

const PlanningContext = createContext<PlanningContextValue | null>(null);
export const usePlanningWorkspace = () => useContext(PlanningContext);

export function PlanningWorkspace({view, available, scope, plans, orders, navigate, select, notice, actions, suggestion, children}: {
  view: PlanningView;
  available: readonly PlanningView[];
  scope: PlanningScope;
  plans: (PlanningRow & {id:string})[];
  orders: PlanningRow[];
  navigate: (view:PlanningView)=>void;
  select: (scope:PlanningScope)=>void;
  notice?: string;
  actions?: ReactNode;
  suggestion?: {active: boolean; open: () => void; content: ReactNode};
  children: ReactNode;
}) {
  const [projectedOrders, setProjectedOrders] = useState<PlanningRow[]>([]);
  const collectOrders = useCallback((rows: PlanningRow[]) => {
    setProjectedOrders(rows.map(({productName, planId, planMonth, workDate}) => ({productName, planId, planMonth, workDate})));
  }, []);
  const months = useMemo(() => new Map(plans.flatMap(plan => plan.planMonth ? [[plan.id,plan.planMonth] as const] : [])), [plans]);
  const options = useMemo(() => planningOptions([...plans, ...orders, ...projectedOrders], months), [plans, orders, projectedOrders, months]);

  return <PlanningContext.Provider value={{scope, months, available, navigate, collectOrders}}>
    <div className="planning-workspace" dir="rtl">
      <header className="planning-workspace-header" aria-label="زمینهٔ برنامه‌ریزی">
        <h1>برنامه‌ریزی تولید</h1>
        <div className="planning-controls">
          <label>محصول
            <select aria-label="محصول" value={scope.product} onChange={event => select({...scope, product:event.target.value})}>
              <option value="">همهٔ محصولات</option>
              {scope.product && !options.products.includes(scope.product) && <option value={scope.product}>{scope.product}</option>}
              {options.products.map(product => <option key={product} value={product}>{product}</option>)}
            </select>
          </label>
          <label>ماه
            <select aria-label="ماه" value={scope.month} onChange={event => select({...scope, month:event.target.value})}>
              <option value="">همهٔ ماه‌ها</option>
              {scope.month && !options.months.includes(scope.month) && <option value={scope.month}>{scope.month}</option>}
              {options.months.map(month => <option key={month} value={month}>{`${jalaliMonths[Number(month.slice(5))-1]} ${monthTitle.format(Number(month.slice(0,4)))}`}</option>)}
            </select>
          </label>
          {actions}
        </div>
        {notice && <p className="notice" role="status">{notice}</p>}
        <nav className="planning-sections" aria-label="بخش‌های برنامه‌ریزی">
          {planningViews.filter(section => section !== 'ppc' && available.includes(section)).map(section =>
            <button type="button" key={section} aria-current={!suggestion?.active && (section === view || (view === 'ppc' && section === 'plan')) ? 'page' : undefined} onClick={() => {if (section !== view || suggestion?.active) navigate(section);}}>{sections[section]}</button>)}
          {suggestion && <button type="button" aria-current={suggestion.active ? 'page' : undefined}
            onClick={()=>{if (!suggestion.active) suggestion.open();}}>پیشنهاد هفتگی تزریق</button>}
          {available.includes('ppc') && <button type="button" className="planning-ppc-link" aria-current={view === 'ppc' ? 'location' : undefined} onClick={() => {if (view !== 'ppc') navigate('ppc');}}>{sections.ppc}</button>}
        </nav>
      </header>
      <div className="planning-section-content">{suggestion?.active ? suggestion.content : children}</div>
    </div>
  </PlanningContext.Provider>;
}
