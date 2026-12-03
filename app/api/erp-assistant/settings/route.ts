import { ownerAccountId } from '../../../lib/factory-hr-approval.mjs';
import { requireSessionUser } from '../../../../db/auth';
import { readAssistantSettings, saveAssistantSettings } from '../../../server/erp-assistant-runtime';
import { AssistantPrivateIssue, assistantPrivateBody, assistantPrivateError, assistantPrivateJson, requireAssistantOrigin } from '../../../server/erp-assistant-private-http';

async function requireSettingsOwner(request: Request, writing = false) {
  requireAssistantOrigin(request,writing);
  const user = await requireSessionUser(request);
  if (user.id !== ownerAccountId) throw new AssistantPrivateIssue('ACCESS_DENIED',403);
  if (new URL(request.url).search) throw new AssistantPrivateIssue('INVALID_ARGUMENTS',400);
}

export async function GET(request: Request) {
  try {
    await requireSettingsOwner(request);
    return assistantPrivateJson(await readAssistantSettings());
  } catch (error) {
    return assistantPrivateError(error);
  }
}

export async function PUT(request: Request) {
  try {
    await requireSettingsOwner(request,true);
    return assistantPrivateJson(await saveAssistantSettings(await assistantPrivateBody(request,'SETTINGS_BODY_TOO_LARGE')));
  } catch (error) {
    return assistantPrivateError(error);
  }
}
