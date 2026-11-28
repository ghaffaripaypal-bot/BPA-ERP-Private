const outcomes = new Map([
  ['warehouse:out:stock-identity', 409],
  ['warehouse:out:stock-balance', 409],
  ['warehouse:out:free-stock', 409],
  ['warehouse:out:quantity-limit', 422],
  ['cleanroom:deliver:request-state', 409],
  ['cleanroom:deliver:delivery-line-or-stock', 409],
  ['transfer:dispatch:transfer-state', 409],
  ['transfer:dispatch:stock-balance', 409],
]);

const guardPaths = new Map([
  ['stock-identity', 'BPA_OUTBOUND_STOCK_IDENTITY'],
  ['stock-balance', 'BPA_OUTBOUND_STOCK_BALANCE'],
  ['free-stock', 'BPA_OUTBOUND_FREE_STOCK'],
  ['request-state', 'BPA_CLEANROOM_REQUEST_STATE'],
  ['delivery-line-or-stock', 'BPA_CLEANROOM_DELIVERY_STATE'],
  ['transfer-state', 'BPA_TRANSFER_DISPATCH_STATE'],
  ['first-receipt', 'BPA_FIRST_RECEIPT_CONFLICT'],
]);

/** Intended rollback statements use a distinguishable SQLite error. */
export function warehouseGuardSql(reason) {
  const path = guardPaths.get(reason);
  if (!path) throw Error('UNKNOWN_WAREHOUSE_DIAGNOSTIC_GUARD');
  return `json_extract('[]', '${path}')`;
}

export function warehouseGuardReason(error) {
  if (!(error instanceof Error)) return null;
  for (const [reason, path] of guardPaths) {
    if (error.message.includes(`bad JSON path: '${path}'`)) return reason;
  }
  return null;
}

/** The reporter receives only fixed server-side outcomes. The sink gets no request data. */
export function createWarehouseDiagnosticReporter({ emit = line => console.warn(line), now = Date.now } = {}) {
  let windowStart = 0, emitted = 0;
  return (response, action, reason) => {
    if (typeof reason !== 'string' || outcomes.get(action + ':' + reason) !== response.status) return response;
    const time = now();
    if (time - windowStart >= 60_000 || time < windowStart) {
      windowStart = time;
      emitted = 0;
    }
    if (emitted >= 30) return response;
    emitted++;
    const [route, phase] = action.split(':');
    try {
      const trace = crypto.randomUUID();
      emit(JSON.stringify({ event: 'WAREHOUSE_ACTION_REJECTED', trace, route, phase, reason, status: response.status }));
      response.headers.set('X-BPA-Diagnostic-Id', trace);
    } catch {
      // The response and transaction are independent of diagnostic availability.
    }
    return response;
  };
}

export const withWarehouseDiagnostic = createWarehouseDiagnosticReporter();
