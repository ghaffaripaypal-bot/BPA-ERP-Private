import { createErpAssistantRoutes } from '../../server/erp-assistant-response';
import { selectedAssistantProvider, assistantUsage } from '../../server/erp-assistant-runtime';
import { beginAssistantTurn, completeAssistantTurn, failAssistantTurn, readAssistantPreviousDialogue, readAssistantPreviousSubject, readAssistantPreviousReport } from '../../server/erp-assistant-history';

const history = {
  begin: beginAssistantTurn,
  complete: completeAssistantTurn,
  fail: failAssistantTurn,
  previousDialogue: readAssistantPreviousDialogue,
  previousSubject: readAssistantPreviousSubject,
  previousReport: readAssistantPreviousReport,
};

const routes = createErpAssistantRoutes(selectedAssistantProvider, assistantUsage, undefined, history);

export async function GET(request: Request) {
  return routes.GET(request);
}

export async function POST(request: Request) {
  return routes.POST(request);
}
