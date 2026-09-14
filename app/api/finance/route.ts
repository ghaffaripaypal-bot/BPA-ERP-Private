import { getD1 } from "../../../db";
import { hasRolePermission, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { ensureAuditSchema } from "../../../db/audit";

const text = (p: Record<string, unknown>, key: string) => String(p[key] ?? "").trim();
const digits = (v: unknown) => String(v ?? '').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
class FinanceError extends Error { constructor(message:string, public status=400){super(message);} }
function money(v:unknown){const value=digits(v).replace(/[,٬\s]/g,'')||'0';if(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value)))throw new FinanceError('مبلغ باید عدد صحیح، غیرمنفی و معتبر به ریال باشد.');return Number(value);}
function date(v:unknown) {
 const s=digits(v).replaceAll('-','/');
 const m=/^(1[34]\d{2})\/(\d{1,2})\/(\d{1,2})$/.exec(s);
 if(!m||+m[2]<1||+m[2]>12||+m[3]<1||+m[3]>(+m[2]<=6?31:30)) throw new FinanceError('تاریخ شمسی معتبر وارد کنید.');
 if(+m[2]===12 && +m[3]===30) {
  const fmt=new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'numeric',day:'numeric',timeZone:'UTC'});
  const exists=Array.from({length:5},(_,i)=>new Date(Date.UTC(+m[1]+622,2,18+i))).some(d=>{
   const parts=Object.fromEntries(fmt.formatToParts(d).map(p=>[p.type,p.value]));
   return +parts.year===+m[1] && +parts.month===12 && +parts.day===30;
  });
  if(!exists) throw new FinanceError('تاریخ شمسی معتبر وارد کنید.');
 }
 return `${m[1]}/${m[2].padStart(2,'0')}/${m[3].padStart(2,'0')}`;
}
const accountColumns=['account_type','name','bank_name','account_no','card_no','iban','opening_balance','is_active'];
const transactionColumns=['account_id','transaction_date','transaction_type','counterparty','description','category','debit','credit','reference_no','notes'];
type Row=Record<string,unknown>;
const revision=(row:Row,columns:string[])=>JSON.stringify(columns.map(c=>row[c]));
async function ensureSchema(){
 const d1=getD1();
 await d1.batch([
 d1.prepare(`CREATE TABLE IF NOT EXISTS finance_accounts (id TEXT PRIMARY KEY NOT NULL,account_type TEXT NOT NULL,name TEXT NOT NULL,bank_name TEXT NOT NULL DEFAULT '',account_no TEXT NOT NULL DEFAULT '',card_no TEXT NOT NULL DEFAULT '',iban TEXT NOT NULL DEFAULT '',opening_balance REAL NOT NULL DEFAULT 0,is_active INTEGER NOT NULL DEFAULT 1,created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
 d1.prepare(`CREATE TABLE IF NOT EXISTS finance_transactions (id TEXT PRIMARY KEY NOT NULL,account_id TEXT NOT NULL,transaction_date TEXT NOT NULL,transaction_type TEXT NOT NULL,counterparty TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '',category TEXT NOT NULL DEFAULT '',debit REAL NOT NULL DEFAULT 0,credit REAL NOT NULL DEFAULT 0,reference_no TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
 d1.prepare('CREATE INDEX IF NOT EXISTS idx_finance_transactions_account_date ON finance_transactions(account_id,transaction_date DESC,created_at DESC)')]);return d1;
}
async function listData(d1:D1Database,accountId=''){
 const [a,t]=await Promise.all([
 d1.prepare(`SELECT a.*,a.opening_balance+COALESCE((SELECT SUM(debit-credit) FROM finance_transactions WHERE account_id=a.id),0) AS balance FROM finance_accounts a ORDER BY is_active DESC,account_type,name,id`).all<Row>(),
 d1.prepare(`SELECT t.*,a.name AS account_name,a.opening_balance+SUM(t.debit-t.credit) OVER (PARTITION BY t.account_id ORDER BY t.transaction_date,t.created_at,t.id ROWS UNBOUNDED PRECEDING) AS running_balance FROM finance_transactions t JOIN finance_accounts a ON a.id=t.account_id ${accountId?'WHERE t.account_id=?':''} ORDER BY t.transaction_date DESC,t.created_at DESC,t.id DESC ${accountId?'':'LIMIT 1000'}`).bind(...(accountId?[accountId]:[])).all<Row>()]);
 return {accounts:a.results.map(r=>({id:r.id,accountType:r.account_type,name:r.name,bankName:r.bank_name,accountNo:r.account_no,cardNo:r.card_no,iban:r.iban,openingBalance:r.opening_balance,isActive:r.is_active,balance:r.balance,revision:revision(r,accountColumns)})),transactions:t.results.map(r=>({id:r.id,accountId:r.account_id,accountName:r.account_name,transactionDate:r.transaction_date,transactionType:r.transaction_type,counterparty:r.counterparty,description:r.description,category:r.category,debit:r.debit,credit:r.credit,referenceNo:r.reference_no,notes:r.notes,createdByName:r.created_by_name,createdAt:r.created_at,runningBalance:r.running_balance,revision:revision(r,transactionColumns)})),ledgerAccountId:accountId};
}
function failure(error:unknown){const message=error instanceof Error?error.message:'';return Response.json({error:message==='AUTH_REQUIRED'?'ابتدا وارد سامانه شوید.':message==='ROLE_PERMISSION_DENIED'?'مجوز این عملیات مالی را ندارید.':error instanceof FinanceError?message:'عملیات مالی انجام نشد؛ دوباره اطلاعات را دریافت کنید.'},{status:message==='AUTH_REQUIRED'?401:message==='ROLE_PERMISSION_DENIED'?403:error instanceof FinanceError?error.status:500});}
export async function GET(request:Request){try{const user=await requireSessionUser(request);await requireRolePermission(user,'finance','view');const d1=await ensureSchema();return Response.json({...await listData(d1,new URL(request.url).searchParams.get('accountId')||''),permissions:{canManage:await hasRolePermission(user,'finance','edit'),canRecord:await hasRolePermission(user,'finance','record')}});}catch(e){return failure(e);}}
export async function POST(request:Request){try{
 const user=await requireSessionUser(request),p=await request.json() as Row,action=text(p,'action'),editing=Boolean(text(p,'id'));
 if(!['save-account','save-transaction','update-transaction'].includes(action))throw new FinanceError('عملیات مالی معتبر نیست.');
 await requireRolePermission(user,'finance','view');await requireRolePermission(user,'finance',action==='save-account'||action==='update-transaction'?'edit':'record');
 const d1=await ensureSchema();await ensureAuditSchema();
 const accountAction=action==='save-account',update=accountAction?editing:action==='update-transaction';
 const table=accountAction?'finance_accounts':'finance_transactions',columns=accountAction?accountColumns:transactionColumns;
 const id=text(p,'id')||(accountAction?'FAC-':'FTX-')+crypto.randomUUID();
 if(action==='save-transaction'&&editing)throw new FinanceError('برای اصلاح گردش از گزینه ویرایش همان رکورد استفاده کنید.');
 const before=update?await d1.prepare(`SELECT * FROM ${table} WHERE id=?`).bind(id).first<Row>():null;
 if(update&&!before)throw new FinanceError('رکورد پیدا نشد؛ فهرست را تازه کنید.',404);
 if(before&&text(p,'expectedRevision')!==revision(before,columns))throw new FinanceError('اطلاعات این رکورد تغییر کرده است؛ فهرست را تازه و ویرایش را دوباره باز کنید.',409);
 let values:unknown[];
 if(accountAction){const kind=text(p,'accountType')||'petty_cash',name=text(p,'name');if(!name||!['bank','petty_cash','cash'].includes(kind))throw new FinanceError('نوع و نام حساب معتبر وارد کنید.');values=[kind,name,text(p,'bankName'),digits(text(p,'accountNo')),digits(text(p,'cardNo')),text(p,'iban'),money(p.openingBalance),p.isActive===false||p.isActive===0?0:1];}
 else{const accountId=text(p,'accountId'),debit=money(p.debit),credit=money(p.credit);if(!accountId||(!debit&&!credit)||(debit&&credit))throw new FinanceError('حساب و فقط یکی از دریافت یا پرداخت را وارد کنید.');const account=await d1.prepare('SELECT id,is_active FROM finance_accounts WHERE id=?').bind(accountId).first<Row>();if(!account||(!account.is_active&&before?.account_id!==accountId))throw new FinanceError('حساب فعال و معتبر انتخاب کنید.');values=[accountId,date(p.transactionDate),debit?'receipt':'payment',text(p,'counterparty'),text(p,'description'),text(p,'category'),debit,credit,text(p,'referenceNo'),text(p,'notes')];}
 const after=Object.fromEntries(columns.map((c,i)=>[c,values[i]])),auditId='AUD-'+crypto.randomUUID();
 const auditArgs=[auditId,'finance',accountAction?(update?'update_account':'create_account'):(update?'update_transaction':'create_transaction'),accountAction?'finance_account':'finance_transaction',id,accountAction?'ذخیره تعریف حساب مالی':'ذخیره گردش مالی',JSON.stringify(before||{}),JSON.stringify(after),user.id,user.displayName];
 const auditInsert='INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)';
 if(before){
  const accountGuard=!accountAction && before.account_id!==values[0];
  const where=['id=?',...columns.map(c=>`${c} IS ?`),...(accountGuard?['EXISTS(SELECT 1 FROM finance_accounts WHERE id=? AND is_active=1)']:[])].join(' AND ');
  const expected=[id,...columns.map(c=>before[c]),...(accountGuard?[values[0]]:[])];
  const results=await d1.batch([
   d1.prepare(`${auditInsert} SELECT ?,?,?,?,?,?,?,?,?,? FROM ${table} WHERE ${where}`).bind(...auditArgs,...expected),
   d1.prepare(`UPDATE ${table} SET ${columns.map(c=>`${c}=?`).join(',')}${accountAction?',updated_at=CURRENT_TIMESTAMP':''} WHERE ${where} AND EXISTS(SELECT 1 FROM audit_events WHERE id=?)`).bind(...values,...expected,auditId)]);
  if(!results[1].meta.changes)throw new FinanceError('هم‌زمان اطلاعات تغییر کرده است؛ فهرست را تازه کنید.',409);
 }else{
  const results=await d1.batch([
   d1.prepare(`INSERT INTO ${table}(id,${columns.join(',')},created_by_user_id,created_by_name) SELECT ${Array(columns.length+3).fill('?').join(',')} ${accountAction?'':'WHERE EXISTS(SELECT 1 FROM finance_accounts WHERE id=? AND is_active=1)'}`).bind(id,...values,user.id,user.displayName,...(accountAction?[]:[values[0]])),
   d1.prepare(`${auditInsert} SELECT ?,?,?,?,?,?,?,?,?,? WHERE changes()=1`).bind(...auditArgs)]);
  if(!results[0].meta.changes)throw new FinanceError('حساب دیگر فعال نیست؛ فهرست را تازه کنید.',409);
 }
 return Response.json({...await listData(d1,text(p,'ledgerAccountId')),documentId:id});
}catch(e){return failure(e);}}
