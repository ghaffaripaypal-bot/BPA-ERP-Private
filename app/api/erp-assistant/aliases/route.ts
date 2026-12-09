import { requireSessionUser } from '../../../../db/auth';
import { assistantAccountOpen } from '../../../server/erp-assistant-account';
import { confirmAssistantAlias, forgetAssistantAlias, readAssistantAliases } from '../../../server/erp-assistant-aliases';
import { AssistantPrivateIssue, assistantPrivateBody, assistantPrivateError, assistantPrivateJson, requireAssistantOrigin } from '../../../server/erp-assistant-private-http';

async function aliasSession(request: Request, writing = false) {
  requireAssistantOrigin(request,writing);
  const user = await requireSessionUser(request);
  if (!assistantAccountOpen(user.id)) throw new AssistantPrivateIssue('ACCESS_DENIED', 403);
  if (new URL(request.url).search) throw new AssistantPrivateIssue('INVALID_ARGUMENTS',400);
  return user;
}

export async function GET(request: Request) {
  try {
    const user = await aliasSession(request);
    return assistantPrivateJson({aliases:await readAssistantAliases(request,user)});
  } catch (error) {
    return assistantPrivateError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await aliasSession(request,true);
    return assistantPrivateJson({alias:await confirmAssistantAlias(request,user,await assistantPrivateBody(request,'ALIAS_BODY_TOO_LARGE'))});
  } catch (error) {
    return assistantPrivateError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await aliasSession(request,true);
    await forgetAssistantAlias(user,await assistantPrivateBody(request,'ALIAS_BODY_TOO_LARGE'));
    return new Response(null,{status:204,headers:{'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin',Vary:'Cookie'}});
  } catch (error) {
    return assistantPrivateError(error);
  }
}
