import {OperationError} from './operation-state.mjs';

export function finishedInboundWarehouseSql(alias) {
  return `(${alias}.code IN ('WH-FP','WH-FIN') OR ${alias}.warehouse_type='finished')`;
}

export function inboundInvoiceText(value) {
  if (value === undefined) return '';
  if (typeof value !== 'string') throw new OperationError('شماره فاکتور/قبض باید متن باشد.',400);
  return value.trim();
}
