import { createErpAssistantRoutes } from '../../server/erp-assistant-response';
import { erpAssistantRuntime } from '../../server/erp-assistant-runtime';
import { beginAssistantTurn, completeAssistantTurn, failAssistantTurn, readAssistantPreviousReport } from '../../server/erp-assistant-history';
import { readAssistantImage } from '../../server/erp-assistant-images';

const history = {
  begin: beginAssistantTurn,
  complete: completeAssistantTurn,
  fail: failAssistantTurn,
  readImage: readAssistantImage,
  previousReport: readAssistantPreviousReport,
};

function routes() {
  const { provider, usage } = erpAssistantRuntime();
  return createErpAssistantRoutes(provider, usage, undefined, history);
}

export async function GET(request: Request) {
  return routes().GET(request);
}

export async function POST(request: Request) {
  return routes().POST(request);
}
