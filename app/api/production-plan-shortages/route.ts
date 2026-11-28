import { productionPlanShortageResponse } from '../../server/production-plan-shortage-response';

// Read-only: no schema ensure, reservation, audit, session activity or mutation.
export async function GET(request: Request) {
  return productionPlanShortageResponse(request);
}
