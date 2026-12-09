import { requireSessionUser } from '../../../../db/auth';
import { assistantAccountOpen } from '../../../server/erp-assistant-account';
import { assistantAccessFingerprint } from '../../../server/erp-assistant-access';
import { readAssistantHistory } from '../../../server/erp-assistant-history';
import { AssistantPrivateIssue, assistantPrivateError, assistantPrivateJson, assistantUuid, conversationKey, requireAssistantOrigin } from '../../../server/erp-assistant-private-http';

export async function GET(request: Request) {
  try {
    requireAssistantOrigin(request);
    const user = await requireSessionUser(request);
    if (!assistantAccountOpen(user.id)) throw new AssistantPrivateIssue('ACCESS_DENIED', 403);
    const params = new URL(request.url).searchParams;
    const keys = [...params.keys()];
    if (new Set(keys).size !== keys.length || keys.some(key => !['conversationId', 'before', 'conversationBefore'].includes(key))) {
      throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
    }
    const conversation = params.has('conversationId') ? conversationKey(params.get('conversationId')) : null;
    const before = assistantUuid(params.get('before'));
    const conversationBefore = params.has('conversationBefore') ? conversationKey(params.get('conversationBefore')) : null;
    if ((params.has('conversationId') && !conversation) || (params.has('before') && !before)
      || (params.has('conversationBefore') && !conversationBefore)) {
      throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
    }
    const fingerprint = await assistantAccessFingerprint(user);
    const page = await readAssistantHistory(user.id, conversation, before, conversationBefore, fingerprint, request);
    if (fingerprint && page.turns.some(turn => turn.mode === 'erp' && turn.answer !== null)) {
      const currentUser = await requireSessionUser(request);
      if (currentUser.id !== user.id) throw new AssistantPrivateIssue('ACCESS_DENIED', 403);
      if (await assistantAccessFingerprint(currentUser) !== fingerprint) {
        return assistantPrivateJson(await readAssistantHistory(user.id, conversation, before, conversationBefore));
      }
    }
    return assistantPrivateJson(page);
  } catch (error) {
    return assistantPrivateError(error);
  }
}
