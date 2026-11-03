import {normalizeSelectSearch} from './select-search.mjs';
import {inReportRange,reportRangeError} from './management-report-filters.mjs';
export const PURCHASE_TERMINAL_STATUSES=Object.freeze(['received','rejected','cancelled']);
/** @param {string} status */
export const isPurchaseTerminal=status=>PURCHASE_TERMINAL_STATUSES.includes(status);
export const purchasePersonKey=row=>row.requestedByUserId||`name:${row.requestedByName||''}`;
export function matchesPurchaseList(row,{query='',person='',status='all',from='',to='',delay='all'}={}){
 if(delay==='overdue'&&row.delay?.overdue!==true||delay==='unknown'&&row.delay?.known===true)return false;
 if(reportRangeError(from,to)||(status!=='all'&&row.status!==status)||(person&&purchasePersonKey(row)!==person))return false;
 if((from||to)&&!inReportRange(row.createdAt,from,to))return false;
 return !query.trim()||normalizeSelectSearch([row.requestNo,row.subject,row.requestedByName,row.supplierName,row.notes,row.items,row.createdAt].join(' ')).includes(normalizeSelectSearch(query));
}
