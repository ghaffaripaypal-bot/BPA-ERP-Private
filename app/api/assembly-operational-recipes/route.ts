import {getRuntimeD1} from '../../../db/runtime-schema';
import {hasRolePermission,requireRolePermission,requireSessionUser} from '../../../db/auth';
import {assemblyRouteOptions} from '../../lib/assembly-flow.mjs';
import {readOperationalRecipeEditor,saveOperationalRecipes} from '../../lib/assembly-operational-recipes.mjs';

const headers = {'Cache-Control':'private, no-store'};
const reply = (value:unknown,status=200) => Response.json(value,{status,headers});
const projection = (state:Awaited<ReturnType<typeof readOperationalRecipeEditor>>,canEdit:boolean,routeKeys:string[]) => ({
  ...state,canEdit,overrides:Object.fromEntries(Object.entries(state.overrides).filter(([key])=>routeKeys.includes(key))),
});
const failure = (error:unknown) => {
  const message = error instanceof Error ? error.message : '';
  if (message === 'AUTH_REQUIRED') return reply({error:'ابتدا وارد سامانه شوید.'},401);
  if (message === 'ROLE_PERMISSION_DENIED' || (error as {code?:string})?.code === 'ACCESS_OPERATION_DENIED')
    return reply({error:'مجوز مشاهده یا تغییر تعریف را ندارید.'},403);
  if (error instanceof Error && 'status' in error && typeof error.status === 'number')
    return reply({error:message},error.status);
  return reply({error:'دریافت یا ذخیرهٔ نسخهٔ مصرف انجام نشد.'},500);
};

async function context(request:Request,productName:unknown) {
  const user=await requireSessionUser(request);
  await requireRolePermission(user,'master-definitions','view');
  const canEdit=user.id==='usr-milad-zamani'&&await hasRolePermission(user,'master-definitions','edit');
  const db=getRuntimeD1();
  if (typeof productName!=='string' || !productName.trim() || productName.length>300)
    throw Object.assign(Error('محصول موردنظر را انتخاب کنید.'),{status:422});
  const flow=await assemblyRouteOptions(db,productName);
  return {user,canEdit,db,flowVersionId:flow.versionId||'',routeKeys:flow.routes.map((route:{entityKey:string})=>route.entityKey)};
}

export async function GET(request:Request) {
  try {
    const {canEdit,db,flowVersionId,routeKeys}=await context(request,new URL(request.url).searchParams.get('productName'));
    return reply(projection(await readOperationalRecipeEditor(db,flowVersionId,routeKeys),canEdit,routeKeys));
  } catch (error) {return failure(error);}
}

export async function POST(request:Request) {
  try {
    const payload=await request.json();
    const {user,canEdit,db,flowVersionId,routeKeys}=await context(request,payload?.productName);
    if (!canEdit) return reply({error:'ذخیرهٔ دستور مصرف عملیاتی به اختیار مدیریت تعریف‌ها نیاز دارد.'},403);
    if (!flowVersionId) return reply({error:'مسیر نصب‌شده برای این محصول پیدا نشد.'},422);
    return reply(projection(await saveOperationalRecipes(db,user,payload,flowVersionId,routeKeys),canEdit,routeKeys));
  } catch (error) {return failure(error);}
}
