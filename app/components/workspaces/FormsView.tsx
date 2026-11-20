"use client";
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import { displayDigits } from "../../lib/display-format.mjs";
import { roleAllowsView } from "../../lib/role-policy.mjs";












import {formatNumber,allowedWorkflowTypes} from "./WorkspaceShared";
import {FormsViewContent} from './FormsViewContent';

export function FormsView(props:Parameters<typeof FormsViewContent>[0]) {
  const requestedId=props.initialOrderId?.trim();
  if(requestedId&&(props.initialFormType||'production')==='production'){
    const allowed=allowedWorkflowTypes(props.currentUser).includes('production')&&roleAllowsView(props.currentUser.roleTitle,'forms')&&Boolean(props.currentUser.permissions?.find(p=>p.viewId==='forms')?.canView);
    const order=allowed?props.productionOrders.find(row=>row.id===requestedId):undefined;
    if(!order||order.status!=='released')return <section className="panel order-source-readonly" aria-label="منشأ دستور تولید">
      <h1>منشأ دستور تولید</h1>
      {order?<><h2><bdi>{order.orderCode}</bdi> · {order.productName}</h2><dl><dt>شناسه دستور</dt><dd><bdi>{order.id}</bdi></dd><dt>تاریخ دستور</dt><dd>{displayDigits(order.workDate)}</dd><dt>هدف</dt><dd>{formatNumber(order.targetCount)}</dd><dt>وضعیت</dt><dd>{({closed:'بسته‌شده',cancelled:'لغوشده',draft:'پیش‌نویس'} as Record<string,string>)[order.status]||'غیرقابل ثبت'}</dd></dl><p>این دستور برای ثبت روزانه باز نیست؛ اطلاعات منبع فقط برای مشاهده نمایش داده می‌شود.</p></>:<p>دستور مورد درخواست یافت نشد یا دسترسی مشاهدهٔ آن فعال نیست.</p>}
      <a href="?view=forms&form=production">بازگشت به دستورهای باز</a>
    </section>;
  }
  return <FormsViewContent {...props}/>;
}
