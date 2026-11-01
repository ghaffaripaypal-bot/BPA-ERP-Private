// Explicit migration switch only; ordinary deployments leave this off.
export function migrationFrozen(bindings){return bindings?.BPA_MIGRATION_READ_ONLY==='1';}
export function migrationBlocksRequest(request,bindings){
 if(!migrationFrozen(bindings))return false;
 // Some historical GET handlers update schema, sessions or derived notifications.
 // No API request may overlap the final export, even if its method is GET.
 return new URL(request.url||'https://migration.invalid/').pathname.startsWith('/api/')||!['GET','HEAD','OPTIONS'].includes(request.method);
}
export function migrationFreezeResponse(){return Response.json({error:'سامانه در حال انتقال است؛ ثبت و ویرایش موقتاً متوقف شده‌اند. اطلاعات فرم را نگه دارید و پس از پایان انتقال دوباره تلاش کنید.',code:'MIGRATION_READ_ONLY'},{status:503,headers:{'Retry-After':'120','Cache-Control':'no-store'}});}
