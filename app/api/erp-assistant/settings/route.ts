import { requireSessionUser } from '../../../../db/auth';
import { readAssistantSettings, saveAssistantSettings } from '../../../server/erp-assistant-runtime';
import { AssistantPrivateIssue, assistantPrivateBody, assistantPrivateError, assistantPrivateJson, requireAssistantOrigin } from '../../../server/erp-assistant-private-http';

async function settingsSession(request: Request, writing = false) {
  requireAssistantOrigin(request,writing);
  if (new URL(request.url).search) throw new AssistantPrivateIssue('INVALID_ARGUMENTS',400);
  return requireSessionUser(request);
}

export async function GET(request: Request) {
  try {
    const user = await settingsSession(request);
    return assistantPrivateJson(await readAssistantSettings(user.id));
  } catch (error) {
    return assistantPrivateError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const user = await settingsSession(request,true);
    return assistantPrivateJson(await saveAssistantSettings(user.id,await assistantPrivateBody(request,'SETTINGS_BODY_TOO_LARGE')));
  } catch (error) {
    return assistantPrivateError(error);
  }
}
