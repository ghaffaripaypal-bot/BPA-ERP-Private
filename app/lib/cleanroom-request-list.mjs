import {tableDateKey, tableSearchText} from './ui-feedback.mjs';

const openStates = new Set(['requested', 'partially_delivered']);
const closedStates = new Set(['delivered', 'cancelled']);

/** Filter and order the complete fetched list before the view applies its display limit.
 * Draft request IDs bypass filters so editing a delivery never hides its form.
 * @template {{id:string,status:string,createdAt?:string,neededDate?:string,lines?:Array<object>}} T
 * @param {T[]} requests
 * @param {{status?:string,search?:string,sort?:string,focusId?:string,pinnedIds?:string[]}} [options]
 * @returns {T[]}
 */
export function selectCleanroomRequests(requests, options = {}) {
  const {status = 'all', search = '', sort = 'created-desc', focusId = '', pinnedIds = []} = options;
  const pinned = new Set(pinnedIds);
  const needle = tableSearchText(search);
  const rows = requests.filter(row => {
    if (pinned.has(row.id)) return true;
    if (focusId) return row.id === focusId;
    if (status === 'open' && !openStates.has(row.status)) return false;
    if (status === 'closed' && !closedStates.has(row.status)) return false;
    const text = [row.id, row.requestNo, row.orderCode, row.requestedByName, row.productName, row.notes,
      row.neededDate, row.createdAt, ...(row.lines || []).flatMap(line => [line.itemName, line.itemCode, line.lotNumber])].join(' ');
    return !needle || tableSearchText(text).includes(needle);
  });
  const field = sort.startsWith('needed-') ? 'neededDate' : 'createdAt';
  const direction = sort.endsWith('-asc') ? 1 : -1;
  const compareDate = (a, b, key, order) => {
    const left = tableDateKey(a[key]), right = tableDateKey(b[key]);
    if (!left || !right) return left ? -1 : right ? 1 : 0;
    return left.localeCompare(right) * order;
  };
  return rows.sort((a, b) => compareDate(a, b, field, direction) ||
    (field === 'neededDate' ? compareDate(a, b, 'createdAt', -1) : 0) || b.id.localeCompare(a.id));
}
