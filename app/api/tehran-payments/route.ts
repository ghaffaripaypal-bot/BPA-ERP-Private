import {requireRolePermission,requireSessionUser} from '../../../db/auth';
import {getRuntimeD1} from '../../../db/runtime-schema';
import {tehranPaymentsExportScope} from '../../lib/access-operations.mjs';

export async function GET(request:Request){
  try{
    const user=await requireSessionUser(request);
    await requireRolePermission(user,tehranPaymentsExportScope,'export');
    const payments=await getRuntimeD1().prepare(`SELECT t.id,t.counterparty,t.transaction_date AS transactionDate,
      t.description,t.credit,t.is_official_invoice AS isOfficialInvoice,t.created_by_name AS createdByName,t.entry_source AS entrySource
      FROM finance_transactions t WHERE t.entry_source='tehran' AND NOT EXISTS (
        SELECT 1 FROM finance_transaction_cancellations c WHERE c.transaction_id=t.id
      ) ORDER BY t.transaction_date DESC,t.created_at DESC,t.id DESC`).all();
    return Response.json({tehranPayments:payments.results,permissions:{canExportTehran:true}},
      {headers:{'Cache-Control':'private, no-store'}});
  }catch(error){
    if(error instanceof Error&&error.message==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401});
    if(error instanceof Error&&error.message==='ROLE_PERMISSION_DENIED')return Response.json({error:'مجوز خروجی پرداخت تهران را ندارید.'},{status:403});
    return Response.json({error:'دریافت فهرست پرداخت‌های تهران انجام نشد.'},{status:500});
  }
}
