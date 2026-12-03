import {getD1} from '../../../../db';
import {getSessionUser,hasRolePermission} from '../../../../db/auth';
import {ownerAccountId} from '../../../lib/factory-hr-approval.mjs';
import {chartPersonnelDirectory,isPersonnelLinkInput,saveChartPersonnelLink} from '../../../lib/org-chart-personnel-links.mjs';

const headers = {'Cache-Control':'private, no-store', Vary:'Cookie'};

async function chartOwner(request:Request) {
  const user = await getSessionUser(request);
  if (!user) return Response.json({error:'ابتدا وارد حساب شوید.'},{status:401,headers});
  if (user.id !== ownerAccountId || !await hasRolePermission(user,'org-chart','view') || !await hasRolePermission(user,'org-chart','edit')) {
    return Response.json({error:'مدیریت اتصال‌ها به حساب مالک و مجوز ویرایش چارت نیاز دارد.'},{status:403,headers});
  }
  return user;
}

export async function GET(request:Request) {
  const user = await chartOwner(request);
  if (user instanceof Response) return user;
  return Response.json(await chartPersonnelDirectory(getD1()),{headers});
}

export async function PUT(request:Request) {
  const user = await chartOwner(request);
  if (user instanceof Response) return user;
  const input = await request.json().catch(() => null);
  if (!isPersonnelLinkInput(input)) return Response.json({error:'حساب، پرونده و اتصال قبلی معتبر لازم است.'},{status:400,headers});
  const result = await saveChartPersonnelLink(getD1(),user,input);
  return Response.json(result,{status:result.ok ? 200 : result.status,headers});
}
