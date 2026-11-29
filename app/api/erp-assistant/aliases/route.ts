import { requireSessionUser } from '../../../../db/auth';
import { confirmAssistantAlias, forgetAssistantAlias, readAssistantAliases } from '../../../server/erp-assistant-aliases';
import { AssistantPrivateIssue, assistantPrivateError, assistantPrivateJson, requireAssistantOrigin } from '../../../server/erp-assistant-private-http';

async function aliasBody(request: Request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json' || !request.body) {
    throw new AssistantPrivateIssue('INVALID_ARGUMENTS',400);
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8',{fatal:true});
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 1024) throw new AssistantPrivateIssue('ALIAS_BODY_TOO_LARGE',413);
      text += decoder.decode(value,{stream:true});
    }
    const value: unknown = JSON.parse(text+decoder.decode());
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_ARGUMENTS');
    return value as Record<string,unknown>;
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof AssistantPrivateIssue) throw error;
    throw new AssistantPrivateIssue('INVALID_ARGUMENTS',400);
  } finally {
    reader.releaseLock();
  }
}

async function aliasSession(request: Request, writing = false) {
  requireAssistantOrigin(request,writing);
  const user = await requireSessionUser(request);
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
    return assistantPrivateJson({alias:await confirmAssistantAlias(request,user,await aliasBody(request))});
  } catch (error) {
    return assistantPrivateError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await aliasSession(request,true);
    await forgetAssistantAlias(user,await aliasBody(request));
    return new Response(null,{status:204,headers:{'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin',Vary:'Cookie'}});
  } catch (error) {
    return assistantPrivateError(error);
  }
}
