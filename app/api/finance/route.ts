import { getD1 } from "../../../db";
import { hasRolePermission, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { ensureAuditSchema } from "../../../db/audit";
import {officialInvoicesExportScope,tehranPaymentsExportScope} from '../../lib/access-operations.mjs';

const text = (p: Record<string, unknown>, key: string) => String(p[key] ?? "").trim();
const digits = (v: unknown) => String(v ?? '').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
class FinanceError extends Error { constructor(message:string, public status=400){super(message);} }
function money(v:unknown){
 const raw=digits(v).trim(),value=raw||'0';
 if((v!==undefined&&v!==null&&typeof v!=='number'&&typeof v!=='string')||!(/^(?:\d+|\d{1,3}(?:[,٬]\d{3})+)$/.test(value)))throw new FinanceError('مبلغ باید عدد صحیح غیرمنفی با جداکننده هزارگان معتبر باشد.',422);
 const amount=Number(value.replace(/[,٬]/g,''));
 if(!Number.isSafeInteger(amount)||amount>10000000000000)throw new FinanceError('مبلغ باید حداکثر ۱۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰ ریال باشد.',422);
 return amount;
}
function checkDirection(p:Row,debit:number,credit:number){
 if(!['debit','credit'].includes(p.direction as string)||(p.direction==='debit'?!(debit>0&&credit===0):!(credit>0&&debit===0)))throw new FinanceError('جهت دریافت یا پرداخت با مبلغ گردش مطابقت ندارد.',422);
}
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
const transactionColumns=['account_id','transaction_date','transaction_type','counterparty','description','category','debit','credit','reference_no','notes','is_official_invoice','entry_source','invoice_received','counterparty_id'];
type Row=Record<string,unknown>;
const activeSql=(alias='finance_transactions')=>`NOT EXISTS(SELECT 1 FROM finance_transaction_cancellations c WHERE c.transaction_id=${alias}.id)`;
const cancellationSchema=`CREATE TABLE IF NOT EXISTS finance_transaction_cancellations(transaction_id TEXT PRIMARY KEY NOT NULL,reason TEXT NOT NULL CHECK(length(trim(reason))>0),cancelled_by_user_id TEXT NOT NULL,cancelled_by_name TEXT NOT NULL,cancelled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,audit_event_id TEXT NOT NULL UNIQUE)`;
async function requireActive(d1:D1Database,id:string){if(await d1.prepare('SELECT transaction_id FROM finance_transaction_cancellations WHERE transaction_id=?').bind(id).first())throw new FinanceError('این گردش باطل شده است و قابل تغییر نیست.',409);}
function checkedAmount(value:unknown){if(typeof value!=='number'||!Number.isSafeInteger(value))throw new FinanceError('مانده دقیق نامشخص است؛ بررسی داده لازم است.',409);return value;}
const cancellationSnapshotSql=`SELECT json_array((SELECT opening_balance FROM finance_accounts WHERE id=?),json((SELECT COALESCE(json_group_array(json_object('row',json(original),'cancel',cancel_id)),'[]') FROM (SELECT json_object(${['id',...transactionColumns,'created_by_user_id','created_by_name','created_at'].map(c=>`'${c}',t.${c}`).join(',')}) AS original,c.audit_event_id AS cancel_id FROM finance_transactions t LEFT JOIN finance_transaction_cancellations c ON c.transaction_id=t.id WHERE t.entry_source=? AND (?='tehran' OR t.account_id=?) ORDER BY t.id)))) AS revision`;
const cancellationScope=(row:Row)=>[row.entry_source==='tehran'?'':row.account_id,row.entry_source,row.entry_source,row.account_id];
async function cancellationPreview(d1:D1Database,id:string){
 let row=await d1.prepare('SELECT * FROM finance_transactions WHERE id=?').bind(id).first<Row>();if(!row)throw new FinanceError('گردش پیدا نشد.',404);
 // Read token, original, account and amounts in one consistent read transaction.
 // A move between scope discovery and this batch fails closed rather than mixing ledgers.
 const reads=await d1.batch<Row>([
  d1.prepare(`SELECT * FROM finance_transactions WHERE id=? AND ${activeSql()}`).bind(id),
  d1.prepare(cancellationSnapshotSql).bind(...cancellationScope(row)),
  d1.prepare(`SELECT t.debit,t.credit FROM finance_transactions t WHERE t.entry_source=? AND (?='tehran' OR t.account_id=?) AND ${activeSql('t')}`).bind(row.entry_source,row.entry_source,row.account_id),
  d1.prepare('SELECT opening_balance FROM finance_accounts WHERE id=?').bind(row.entry_source==='tehran'?'':row.account_id)
 ]);
 const stable=reads[0].results[0];if(!stable||revision(stable,transactionColumns)!==revision(row,transactionColumns))throw new FinanceError('گردش تغییر کرده یا باطل شده است؛ پیش‌نمایش را تازه کنید.',409);
 row=stable;const snapshot=reads[1].results[0],rows=reads[2].results,account=row.entry_source==='tehran'?null:reads[3].results[0];
 if(row.entry_source!=='tehran'&&!account)throw new FinanceError('مانده دقیق نامشخص است.',409);
 let current=account?checkedAmount(account.opening_balance):0;
 for(const entry of rows)current=checkedAmount(current+(row.entry_source==='tehran'?checkedAmount(entry.credit):checkedAmount(entry.debit)-checkedAmount(entry.credit)));
 const effect=row.entry_source==='tehran'?-checkedAmount(row.credit):checkedAmount(row.credit)-checkedAmount(row.debit);
 return {row,id,revision:revision(row,transactionColumns),ledgerRevision:String(snapshot?.revision),currentBalance:current,effect,projectedBalance:checkedAmount(current+effect),entrySource:row.entry_source};
}

function invoiceFlag(value:unknown,fallback:unknown=0){if(value===undefined)return Number(fallback)||0;if(typeof value!=="boolean")throw new FinanceError("گزینه فاکتور رسمی معتبر نیست.");return value?1:0;}
function receivedFlag(value:unknown,fallback:unknown=0){if(value===undefined)return Number(fallback)||0;if(typeof value!=="boolean")throw new FinanceError('گزینه فاکتور دریافت شد معتبر نیست.');return value?1:0;}
function transactionData(r:Row){return {id:r.id,accountId:r.account_id,accountName:r.entry_source==='tehran'?'پرداخت از تهران':r.account_name,transactionDate:r.transaction_date,transactionType:r.transaction_type,counterparty:r.counterparty,counterpartyId:r.counterparty_id??null,description:r.description,category:r.category,debit:r.debit,credit:r.credit,referenceNo:r.reference_no,notes:r.notes,createdByName:r.created_by_name,createdAt:r.created_at,runningBalance:Number.isSafeInteger(r.running_balance)?r.running_balance:null,isOfficialInvoice:Boolean(r.is_official_invoice),invoiceReceived:Boolean(r.invoice_received),entrySource:r.entry_source,revision:r.cancelled_at?JSON.stringify([revision(r,transactionColumns),'cancelled',r.cancelled_at]):revision(r,transactionColumns),status:r.cancelled_at?'cancelled':'active',can_edit:!r.cancelled_at,can_delete:!r.cancelled_at,lock_reason:r.cancelled_at?'گردش باطل‌شده':null,cancellationReason:r.cancellation_reason,cancelledAt:r.cancelled_at,cancelledByName:r.cancelled_by_name};}
const revision=(row:Row,columns:string[])=>JSON.stringify(columns.map(c=>row[c]));
// FIN-07: neither the visible value nor its concurrency token may reveal IBAN.
const maskedIban=(value:unknown)=>{const text=String(value??'').trim();return text?'•••• '+(text.length>4?text.slice(-4):''):'';};
async function accountRevision(row:Row){const bytes=new TextEncoder().encode(revision(row,accountColumns));return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');}

const financeCategoryKind='finance_expense_category';
const initialCategories=['مصرفی','ارسال','صبحانه','ناهار پرسنل','اداری','تجهیزات','خدمات','متفرقه','ابزارآلات'];
const categoryName=(value:unknown)=>String(value??'').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/\s+/g,' ').trim();
async function categoryData(d1:D1Database){return (await d1.prepare("SELECT d.id,d.name,d.is_active AS isActive,COALESCE(t.usageCount,0) AS usageCount,COALESCE(t.totalExpense,0) AS totalExpense,COALESCE(t.totalReceipt,0) AS totalReceipt FROM master_definitions d LEFT JOIN (SELECT category,COUNT(*) AS usageCount,SUM(credit) AS totalExpense,SUM(debit) AS totalReceipt FROM finance_transactions WHERE NOT EXISTS(SELECT 1 FROM finance_transaction_cancellations c WHERE c.transaction_id=finance_transactions.id) GROUP BY category) t ON t.category=d.name WHERE d.category=? ORDER BY d.is_active DESC,d.sort_order,d.name").bind(financeCategoryKind).all<Row>()).results.map(r=>({...r,revision:JSON.stringify([r.name,r.isActive])}));}
async function saveCategory(d1:D1Database,user:Awaited<ReturnType<typeof requireSessionUser>>,p:Row){
 const id=text(p,'id')||'FINCAT-'+crypto.randomUUID(),name=categoryName(p.name),active=p.isActive===false?0:1;
 if(!name||name.length>80)throw new FinanceError('نام دسته باید بین ۱ تا ۸۰ نویسه باشد.');
 const before=text(p,'id')?await d1.prepare('SELECT * FROM master_definitions WHERE id=? AND category=?').bind(id,financeCategoryKind).first<Row>():null;
 if(text(p,'id')&&!before)throw new FinanceError('دسته پیدا نشد.',404);
 if(before&&text(p,'expectedRevision')!==JSON.stringify([before.name,before.is_active]))throw new FinanceError('دسته تغییر کرده است؛ فهرست را تازه کنید.',409);
 const auditId='AUD-'+crypto.randomUUID();
 const guard=`NOT EXISTS(SELECT 1 FROM master_definitions WHERE category=? AND name=? AND id<>?)`;
 const condition=before?`EXISTS(SELECT 1 FROM master_definitions WHERE id=? AND category=? AND name=? AND is_active=?) AND ${guard}`:guard;
 const args=before?[id,financeCategoryKind,before.name,before.is_active,financeCategoryKind,name,id]:[financeCategoryKind,name,id];
 const statements=[d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) SELECT ?,'finance',?,'finance_category',?,?,?,?,?,? WHERE ${condition}`).bind(auditId,before?(active?'update_category':'delete_category'):'create_category',id,'مدیریت دسته مالی',JSON.stringify(before||{}),JSON.stringify({name,isActive:active,renameHistorical:!!before&&before.name!==name}),user.id,user.displayName,...args)];
 if(before){
  statements.push(d1.prepare('UPDATE master_definitions SET name=?,is_active=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND EXISTS(SELECT 1 FROM audit_events WHERE id=?)').bind(name,active,id,auditId));
  if(before.name!==name)statements.push(d1.prepare('UPDATE finance_transactions SET category=? WHERE category=? AND NOT EXISTS(SELECT 1 FROM finance_transaction_cancellations c WHERE c.transaction_id=finance_transactions.id) AND EXISTS(SELECT 1 FROM audit_events WHERE id=?)').bind(name,before.name,auditId));
 }else statements.push(d1.prepare('INSERT INTO master_definitions(id,category,code,name,is_active,created_by_user_id,created_by_name) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM audit_events WHERE id=?)').bind(id,financeCategoryKind,id,name,active,user.id,user.displayName,auditId));
 const result=await d1.batch(statements);if(!result[0].meta.changes)throw new FinanceError('نام دسته تکراری است یا اطلاعات هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',409);
 return Response.json({...await listData(d1,text(p,'ledgerAccountId'),await hasRolePermission(user,'finance','edit')),documentId:id});
}
async function ensureSchema(){
 const d1=getD1();
 await d1.prepare(cancellationSchema).run();
 await d1.batch([
 d1.prepare(`CREATE TABLE IF NOT EXISTS finance_accounts (id TEXT PRIMARY KEY NOT NULL,account_type TEXT NOT NULL,name TEXT NOT NULL,bank_name TEXT NOT NULL DEFAULT '',account_no TEXT NOT NULL DEFAULT '',card_no TEXT NOT NULL DEFAULT '',iban TEXT NOT NULL DEFAULT '',opening_balance REAL NOT NULL DEFAULT 0,is_active INTEGER NOT NULL DEFAULT 1,created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
 d1.prepare(`CREATE TABLE IF NOT EXISTS finance_transactions (id TEXT PRIMARY KEY NOT NULL,account_id TEXT NOT NULL,transaction_date TEXT NOT NULL,transaction_type TEXT NOT NULL,counterparty TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '',category TEXT NOT NULL DEFAULT '',debit REAL NOT NULL DEFAULT 0,credit REAL NOT NULL DEFAULT 0,reference_no TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
 d1.prepare('CREATE INDEX IF NOT EXISTS idx_finance_transactions_account_date ON finance_transactions(account_id,transaction_date DESC,created_at DESC)')]);
 const columns=(await d1.prepare('PRAGMA table_info(finance_transactions)').all<Row>()).results;
 for(const [name,definition] of [['is_official_invoice','INTEGER NOT NULL DEFAULT 0 CHECK(is_official_invoice IN (0,1))'],['entry_source',"TEXT NOT NULL DEFAULT 'account' CHECK(entry_source IN ('account','tehran'))"],['invoice_received','INTEGER NOT NULL DEFAULT 0 CHECK(invoice_received IN (0,1))'],['counterparty_id','TEXT REFERENCES finance_counterparties(id) ON DELETE RESTRICT']]){
  if(!columns.some(column=>column.name===name))try{await d1.prepare(`ALTER TABLE finance_transactions ADD COLUMN ${name} ${definition}`).run();}catch(error){const current=(await d1.prepare('PRAGMA table_info(finance_transactions)').all<Row>()).results;if(!current.some(column=>column.name===name))throw error;}
 }
 await d1.prepare('CREATE INDEX IF NOT EXISTS idx_finance_source_invoice_date ON finance_transactions(entry_source,is_official_invoice,transaction_date)').run();
 await d1.batch(initialCategories.map((name,index)=>d1.prepare('INSERT OR IGNORE INTO master_definitions(id,category,code,name,sort_order) VALUES(?,?,?,?,?)').bind('FINCAT-DEFAULT-'+index,financeCategoryKind,'DEFAULT-'+index,name,index)));
 return d1;
}
async function listData(d1:D1Database,accountId='',canManage=true){
 const [a,t,tehran,invoices,pettyNames]=await Promise.all([
 d1.prepare(`SELECT a.*,a.opening_balance+COALESCE((SELECT SUM(debit-credit) FROM finance_transactions WHERE account_id=a.id AND entry_source='account' AND NOT EXISTS(SELECT 1 FROM finance_transaction_cancellations c WHERE c.transaction_id=finance_transactions.id)),0) AS balance FROM finance_accounts a ORDER BY is_active DESC,account_type,name,id`).all<Row>(),
 d1.prepare(`SELECT t.*,a.name AS account_name,a.opening_balance+SUM(t.debit-t.credit) OVER (PARTITION BY t.account_id ORDER BY t.transaction_date,t.created_at,t.id ROWS UNBOUNDED PRECEDING) AS running_balance FROM finance_transactions t JOIN finance_accounts a ON a.id=t.account_id WHERE t.entry_source='account' AND ${activeSql('t')} ${accountId?'AND t.account_id=?':''} ORDER BY t.transaction_date DESC,t.created_at DESC,t.id DESC ${accountId?'':'LIMIT 1000'}`).bind(...(accountId?[accountId]:[])).all<Row>(),
 d1.prepare("SELECT * FROM finance_transactions WHERE entry_source='tehran' AND NOT EXISTS(SELECT 1 FROM finance_transaction_cancellations c WHERE c.transaction_id=finance_transactions.id) ORDER BY transaction_date DESC,created_at DESC,id DESC").all<Row>(),
 d1.prepare("SELECT t.*,a.name AS account_name FROM finance_transactions t LEFT JOIN finance_accounts a ON a.id=t.account_id WHERE t.is_official_invoice=1 AND NOT EXISTS(SELECT 1 FROM finance_transaction_cancellations c WHERE c.transaction_id=t.id) ORDER BY t.transaction_date DESC,t.created_at DESC,t.id DESC").all<Row>(),
 // Names only, from the full view-authorized petty history, including cancelled originals.
 d1.prepare("SELECT t.counterparty FROM finance_transactions t JOIN finance_accounts a ON a.id=t.account_id WHERE a.account_type='petty_cash' AND t.entry_source='account' AND TRIM(t.counterparty)<>'' ORDER BY t.created_at,t.id").all<Row>()]);
 const pettyCounterpartySuggestions:string[]=[],seenNames=new Set<string>();
 for(const row of pettyNames.results){
  const original=String(row.counterparty??'');
  // Match existing normalizeCounterparty letter/digit/spacing rules without changing stored text.
  const key=digits(original).replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,' ').trim().toLocaleLowerCase('fa');
  if(key&&!seenNames.has(key)){seenNames.add(key);pettyCounterpartySuggestions.push(original);}
 }
 const dto=(r:Row)=>({...transactionData(r),can_edit:canManage,can_delete:canManage,lock_reason:canManage?null:'مجوز ویرایش مالی ندارید.'});
 return {pettyCounterpartySuggestions,categories:await categoryData(d1),accounts:await Promise.all(a.results.map(async r=>({id:r.id,accountType:r.account_type,name:r.name,bankName:r.bank_name,accountNo:r.account_no,cardNo:r.card_no,iban:maskedIban(r.iban),openingBalance:r.opening_balance,isActive:r.is_active,balance:r.balance,revision:await accountRevision(r)}))),transactions:t.results.map(dto),tehranPayments:tehran.results.map(dto),tehranTotal:tehran.results.reduce((total,r)=>total+Number(r.credit),0),officialInvoices:invoices.results.map(dto),ledgerAccountId:accountId};
}
function failure(error:unknown){const message=error instanceof Error?error.message:'';return Response.json({error:message==='AUTH_REQUIRED'?'ابتدا وارد سامانه شوید.':message==='ROLE_PERMISSION_DENIED'?'مجوز این عملیات مالی را ندارید.':error instanceof FinanceError?message:'عملیات مالی انجام نشد؛ دوباره اطلاعات را دریافت کنید.'},{status:message==='AUTH_REQUIRED'?401:message==='ROLE_PERMISSION_DENIED'?403:error instanceof FinanceError?error.status:500});}
// A deterministic snapshot protects account deletion from newly added or edited entries.
const snapshotColumns=['id',...transactionColumns,'created_by_user_id','created_by_name','created_at'];
const ledgerSnapshotSql=`(SELECT COALESCE(json_group_array(json_object(${snapshotColumns.map(c=>`'${c}',${c}`).join(',')})), '[]') FROM (SELECT * FROM finance_transactions WHERE account_id=finance_accounts.id ORDER BY id))`;
async function accountDeletionSnapshot(d1:D1Database,id:string) {
 const row=await d1.prepare(`SELECT finance_accounts.*,${ledgerSnapshotSql} AS entries FROM finance_accounts WHERE id=?`).bind(id).first<Row>();
 if(!row) throw new FinanceError('حساب پیدا نشد؛ فهرست را تازه کنید.',404);
 const entries=String(row.entries), account={...row};delete account.entries;
 const bytes=new TextEncoder().encode(revision(account,accountColumns)+entries);
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 const token=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
 const transactions=JSON.parse(entries) as Row[];
 return {account,entries,transactions,token};
}
async function deleteFinance(d1:D1Database,user:Awaited<ReturnType<typeof requireSessionUser>>,p:Row) {
 const accountAction=text(p,'action')==='delete-account',id=text(p,'id'),reason=text(p,'reason');
 if(!id||!reason||p.confirmed!==true) throw new FinanceError('تأیید حذف و دلیل آن الزامی است.');
 const auditId='AUD-'+crypto.randomUUID();
 const auditInsert='INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)';
 let before:Row,entries='',transactions:Row[]=[];
 if(accountAction){
  if(await d1.prepare('SELECT id FROM finance_transactions WHERE account_id=? LIMIT 1').bind(id).first())throw new FinanceError('حساب دارای گردش فعال یا باطل‌شده قابل حذف نیست؛ آن را غیرفعال کنید.',409);
  const snapshot=await accountDeletionSnapshot(d1,id);
  before=snapshot.account;entries=snapshot.entries;transactions=snapshot.transactions;
  if(text(p,'expectedRevision')!==snapshot.token) throw new FinanceError('حساب یا گردش‌های آن تغییر کرده‌اند؛ پیش‌نمایش حذف را دوباره باز کنید.',409);
  if(text(p,'confirmName')!==before.name) throw new FinanceError('برای حذف کامل، نام حساب را دقیق وارد کنید.');
 }else{
  const preview=await cancellationPreview(d1,id);before=preview.row;
  if(text(p,'expectedRevision')!==preview.revision||text(p,'expectedLedgerRevision')!==preview.ledgerRevision)throw new FinanceError('گردش یا مانده تغییر کرده است؛ پیش‌نمایش ابطال را تازه کنید.',409);
  const guard=`id=? AND ${activeSql()} AND (${cancellationSnapshotSql})=?`;
  const results=await d1.batch([
   d1.prepare(`${auditInsert} SELECT ?,'finance','delete_transaction','finance_transaction',?,?,?,?,?,? FROM finance_transactions WHERE ${guard}`).bind(auditId,id,reason,JSON.stringify(before),JSON.stringify({cancelled:true,reason}),user.id,user.displayName,id,...cancellationScope(before),preview.ledgerRevision),
   d1.prepare('INSERT INTO finance_transaction_cancellations(transaction_id,reason,cancelled_by_user_id,cancelled_by_name,audit_event_id) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM audit_events WHERE id=?)').bind(id,reason,user.id,user.displayName,auditId,auditId)
  ]);
  if(!results[0].meta.changes)throw new FinanceError('گردش یا مانده هم‌زمان تغییر کرده است؛ پیش‌نمایش ابطال را تازه کنید.',409);
  return Response.json({...await listData(d1,text(p,'ledgerAccountId'),await hasRolePermission(user,'finance','edit')),documentId:id});
 }
 const table=accountAction?'finance_accounts':'finance_transactions',columns=accountAction?accountColumns:transactionColumns;
 const where=['id=?',...(!accountAction?[activeSql()]:[]),...columns.map(c=>`${c} IS ?`),...(accountAction?[`${ledgerSnapshotSql} IS ?`,`NOT EXISTS(SELECT 1 FROM finance_transactions WHERE account_id=finance_accounts.id)`]:[])].join(' AND ');
 const expected=[id,...columns.map(c=>before[c]),...(accountAction?[entries]:[])];
 const args=[auditId,'finance',accountAction?'delete_account':'delete_transaction',accountAction?'finance_account':'finance_transaction',id,reason,JSON.stringify(accountAction?{account:before,transactions}:before),JSON.stringify({deleted:true,reason,deletedTransactionCount:accountAction?transactions.length:1}),user.id,user.displayName];
 const statements=[d1.prepare(`${auditInsert} SELECT ?,?,?,?,?,?,?,?,?,? FROM ${table} WHERE ${where}`).bind(...args,...expected)];
 statements.push(d1.prepare(`DELETE FROM ${table} WHERE id=? AND EXISTS(SELECT 1 FROM audit_events WHERE id=?)`).bind(id,auditId));
 const results=await d1.batch(statements);
 if(!results[results.length-1].meta.changes) throw new FinanceError('اطلاعات هم‌زمان تغییر کرده است؛ حذف انجام نشد. فهرست را تازه کنید.',409);
 return Response.json({...await listData(d1,text(p,'ledgerAccountId'),await hasRolePermission(user,'finance','edit')),documentId:id});
}
async function expenseReport(d1:D1Database,query:URLSearchParams) {
 const from=date(query.get('from')),to=date(query.get('to'));
 if(from>to)throw new FinanceError('تاریخ پایان نباید قبل از تاریخ شروع باشد.');
 const scope=query.get('scope')||'all';
 if(!['all','selected'].includes(scope))throw new FinanceError('محدوده حساب‌ها معتبر نیست.');
 const categoryFilter=categoryName(query.get('category'));
 const ids=[...new Set(query.getAll('accountId').filter(Boolean))];
 if(scope==='selected'&&!ids.length)throw new FinanceError('حداقل یک حساب یا تنخواه انتخاب کنید.');
 const accounts=(await d1.prepare('SELECT id,name,is_active FROM finance_accounts ORDER BY name,id').all<Row>()).results;
 if(scope==='selected'&&ids.some(id=>!accounts.some(a=>a.id===id)))throw new FinanceError('یکی از حساب‌ها دیگر موجود نیست؛ فهرست را تازه کنید.');
 const selected=scope==='all'?accounts:accounts.filter(a=>ids.includes(String(a.id)));
 const groups=(await d1.prepare(`SELECT COALESCE(NULLIF(TRIM(category),''),'بدون دسته‌بندی') AS category,SUM(credit) AS expense,SUM(debit) AS receipt,COUNT(*) AS count FROM finance_transactions WHERE NOT EXISTS(SELECT 1 FROM finance_transaction_cancellations c WHERE c.transaction_id=finance_transactions.id) AND transaction_date>=? AND transaction_date<=? AND account_id IN (SELECT value FROM json_each(?)) AND (?='' OR COALESCE(NULLIF(TRIM(category),''),'بدون دسته‌بندی')=?) GROUP BY COALESCE(NULLIF(TRIM(category),''),'بدون دسته‌بندی') ORDER BY expense DESC,category`).bind(from,to,JSON.stringify(selected.map(a=>a.id)),categoryFilter,categoryFilter).all<Row>()).results;
 return Response.json({report:{from,to,categoryFilter,accounts:selected.map(a=>({id:a.id,name:a.name})),totalExpense:groups.reduce((n,r)=>n+Number(r.expense),0),totalReceipt:groups.reduce((n,r)=>n+Number(r.receipt),0),transactionCount:groups.reduce((n,r)=>n+Number(r.count),0),categories:groups.map(r=>({category:r.category,expense:Number(r.expense),receipt:Number(r.receipt),transactionCount:Number(r.count)}))}});
}
export async function GET(request:Request){try{
 const user=await requireSessionUser(request);await requireRolePermission(user,'finance','view');
 const query=new URL(request.url).searchParams,deleteId=query.get('deleteAccountId');
 if(deleteId||query.get('cancelTransactionId'))await requireRolePermission(user,'finance','edit');
 const d1=await ensureSchema();
 if(query.get('cancelTransactionId')){const preview=await cancellationPreview(d1,query.get('cancelTransactionId')!);return Response.json({preview:{...preview,row:undefined}});}
 if(query.get('history')==='cancelled'){
  const accountId=query.get('accountId')||'',cursor=query.get('cursor')||'';
  const rows=(await d1.prepare(`SELECT t.*,a.name AS account_name,c.reason AS cancellation_reason,c.cancelled_at,c.cancelled_by_name FROM finance_transactions t JOIN finance_transaction_cancellations c ON c.transaction_id=t.id LEFT JOIN finance_accounts a ON a.id=t.account_id WHERE (?='' OR t.account_id=?) AND (?='' OR c.cancelled_at||'|'||t.id<?) ORDER BY c.cancelled_at DESC,t.id DESC LIMIT 51`).bind(accountId,accountId,cursor,cursor).all<Row>()).results;
  const page=rows.slice(0,50),last=page.at(-1);return Response.json({history:page.map(transactionData),nextCursor:rows.length>50&&last?`${last.cancelled_at}|${last.id}`:null});
 }
 if(query.get('report')==='expenses')return await expenseReport(d1,query);
 if(deleteId){const snapshot=await accountDeletionSnapshot(d1,deleteId);return Response.json({preview:{id:deleteId,name:snapshot.account.name,transactionCount:snapshot.transactions.length,can_delete:snapshot.transactions.length===0,lock_reason:snapshot.transactions.length?'حساب دارای گردش فعال یا باطل‌شده قابل حذف نیست؛ آن را غیرفعال کنید.':null,balance:Number(snapshot.account.opening_balance)+snapshot.transactions.reduce((sum,t)=>sum+Number(t.debit)-Number(t.credit),0),revision:snapshot.token}});}
 const [canManage,canRecord,canExportTehran,canExportOfficialInvoices]=await Promise.all([
  hasRolePermission(user,'finance','edit'),hasRolePermission(user,'finance','record'),
  hasRolePermission(user,tehranPaymentsExportScope,'export'),hasRolePermission(user,officialInvoicesExportScope,'export'),
 ]);
 return Response.json({...await listData(d1,query.get('accountId')||'',canManage),permissions:{canManage,canRecord,canExportTehran,canExportOfficialInvoices}});
}catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(e);}}
async function setInvoiceReceived(d1:D1Database,user:Awaited<ReturnType<typeof requireSessionUser>>,p:Row){
 const id=text(p,'id'),before=await d1.prepare('SELECT * FROM finance_transactions WHERE id=?').bind(id).first<Row>();
 if(!before)throw new FinanceError('گردش پیدا نشد؛ فهرست را تازه کنید.',404);
 await requireActive(d1,id);
 if(before.entry_source!=='account')throw new FinanceError('این گزینه مربوط به دفتر گردش حساب است.');
 if(text(p,'expectedRevision')!==revision(before,transactionColumns))throw new FinanceError('گردش تغییر کرده است؛ فهرست را تازه و دوباره تلاش کنید.',409);
 if(p.invoiceReceived===undefined)throw new FinanceError('وضعیت دریافت فاکتور را مشخص کنید.');
 const flag=receivedFlag(p.invoiceReceived),auditId='AUD-'+crypto.randomUUID();
 const where=['id=?',activeSql(),...transactionColumns.map(c=>`${c} IS ?`)].join(' AND '),expected=[id,...transactionColumns.map(c=>before[c])];
 const results=await d1.batch([
  d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) SELECT ?,'finance','set_invoice_received','finance_transaction',?,?,?,?,?,? FROM finance_transactions WHERE ${where}`).bind(auditId,id,'تغییر وضعیت تحویل فاکتور',JSON.stringify(before),JSON.stringify({...before,invoice_received:flag}),user.id,user.displayName,...expected),
  d1.prepare(`UPDATE finance_transactions SET invoice_received=? WHERE ${where} AND EXISTS(SELECT 1 FROM audit_events WHERE id=?)`).bind(flag,...expected,auditId)
 ]);
 if(!results[1].meta.changes)throw new FinanceError('گردش هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',409);
 return Response.json({...await listData(d1,text(p,'ledgerAccountId'),await hasRolePermission(user,'finance','edit')),documentId:id});
}
export async function POST(request:Request){try{
 const user=await requireSessionUser(request),p=await request.json() as Row,action=text(p,'action'),editing=Boolean(text(p,'id'));
 if(!['save-account','save-transaction','update-transaction','delete-account','delete-transaction','save-category','save-tehran-payment','update-tehran-payment','set-invoice-received'].includes(action))throw new FinanceError('عملیات مالی معتبر نیست.');
 await requireRolePermission(user,'finance','view');await requireRolePermission(user,'finance',['save-transaction','save-tehran-payment'].includes(action)?'record':'edit');
 const d1=await ensureSchema();await ensureAuditSchema();
 if(action==='set-invoice-received')return await setInvoiceReceived(d1,user,p);
 if(action==='save-category')return await saveCategory(d1,user,p);
 if(action==='delete-account'||action==='delete-transaction')return await deleteFinance(d1,user,p);
 const tehranAction=['save-tehran-payment','update-tehran-payment'].includes(action);
 const accountAction=action==='save-account',update=accountAction?editing:['update-transaction','update-tehran-payment'].includes(action);
 const table=accountAction?'finance_accounts':'finance_transactions',columns=accountAction?accountColumns:transactionColumns;
 const id=text(p,'id')||(accountAction?'FAC-':'FTX-')+crypto.randomUUID();
 if(['save-transaction','save-tehran-payment'].includes(action)&&editing)throw new FinanceError('برای اصلاح گردش از گزینه ویرایش همان رکورد استفاده کنید.');
 const before=update?await d1.prepare(`SELECT * FROM ${table} WHERE id=?`).bind(id).first<Row>():null;
 if(update&&!accountAction)await requireActive(d1,id);
 if(update&&!before)throw new FinanceError('رکورد پیدا نشد؛ فهرست را تازه کنید.',404);
 if(before&&text(p,'expectedRevision')!==(accountAction?await accountRevision(before):revision(before,columns)))throw new FinanceError('اطلاعات این رکورد تغییر کرده است؛ فهرست را تازه و ویرایش را دوباره باز کنید.',409);
 if(before&&!accountAction&&before.entry_source!==(tehranAction?'tehran':'account'))throw new FinanceError('برای ویرایش، مسیر همان دفتر را انتخاب کنید.');
 let values:unknown[];
 let transactionAccountType="";
 if(accountAction){let iban=Object.prototype.hasOwnProperty.call(p,'iban')?text(p,'iban'):String(before?.iban??'');if(/[•*●…]/u.test(iban)){if(!before||iban!==maskedIban(before.iban))throw new FinanceError('برای تغییر شبا، شمارهٔ کامل جدید وارد کنید.');iban=String(before.iban??'');}const kind=text(p,'accountType')||'petty_cash',name=text(p,'name');if(!name||!['bank','petty_cash','cash'].includes(kind))throw new FinanceError('نوع و نام حساب معتبر وارد کنید.');values=[kind,name,text(p,'bankName'),digits(text(p,'accountNo')),digits(text(p,'cardNo')),iban,money(p.openingBalance),p.isActive===false||p.isActive===0?0:1];}
 else if(tehranAction){if(text(p,'accountId')||money(p.debit))throw new FinanceError('پرداخت تهران مستقل است و دریافت یا حساب تنخواه نمی‌پذیرد.');const credit=money(p.credit);checkDirection(p,0,credit);if(!credit)throw new FinanceError('مبلغ پرداخت باید مثبت باشد.',422);const name=Object.prototype.hasOwnProperty.call(p,'counterparty')?text(p,'counterparty'):String(before?.counterparty??'');if(!name||!text(p,'description'))throw new FinanceError('طرف حساب، شرح و مبلغ پرداخت مثبت الزامی است.');values=['',date(p.transactionDate),'payment',name,text(p,'description'),'',0,credit,text(p,'referenceNo'),text(p,'notes'),invoiceFlag(p.isOfficialInvoice,before?.is_official_invoice),'tehran'];}
 else{if(p.entrySource&&p.entrySource!=='account')throw new FinanceError('مسیر ثبت گردش معتبر نیست.');const accountId=text(p,'accountId'),debit=money(p.debit),credit=money(p.credit);checkDirection(p,debit,credit);if(!debit&&!credit)throw new FinanceError('مبلغ گردش باید مثبت باشد.',422);if(!accountId||(debit&&credit))throw new FinanceError('حساب و فقط یکی از دریافت یا پرداخت را وارد کنید.');const account=await d1.prepare('SELECT id,is_active,account_type FROM finance_accounts WHERE id=?').bind(accountId).first<Row>();if(!account||(!account.is_active&&before?.account_id!==accountId))throw new FinanceError('حساب فعال و معتبر انتخاب کنید.');transactionAccountType=String(account.account_type);const category=categoryName(p.category);if(category&&before?.category!==category&&!await d1.prepare('SELECT id FROM master_definitions WHERE category=? AND name=? AND is_active=1').bind(financeCategoryKind,category).first())throw new FinanceError('دسته فعال و معتبر انتخاب کنید؛ فهرست را تازه کنید.');values=[accountId,date(p.transactionDate),debit?'receipt':'payment',text(p,'counterparty'),text(p,'description'),category,debit,credit,text(p,'referenceNo'),text(p,'notes'),invoiceFlag(p.isOfficialInvoice,before?.is_official_invoice),'account'];}
 // Petty cash stores the supplied name without a master identity. Other ledgers preserve their identity rules.
 // Changing an existing identity uses the separate reasoned/audited link endpoint.
 let selectedCounterparty:Row|null=null;
 if(!accountAction&&(tehranAction||transactionAccountType==='petty_cash')){
  if(before&&!Object.prototype.hasOwnProperty.call(p,'counterparty'))values[3]=before.counterparty;
  values.push(receivedFlag(p.invoiceReceived,before?.invoice_received),null);
 }else if(!accountAction){
  const selectedId=Object.prototype.hasOwnProperty.call(p,'counterpartyId')?text(p,'counterpartyId'):String(before?.counterparty_id??'');
  if(before&&selectedId!==String(before.counterparty_id??''))throw new FinanceError('اتصال طرف حساب موجود را از بخش طرف حساب‌ها با دلیل تغییر دهید.',409);
  if(selectedId&&!before){selectedCounterparty=await d1.prepare('SELECT id,name,version FROM finance_counterparties WHERE id=? AND canonical_id=id AND is_active=1').bind(selectedId).first<Row>();if(!selectedCounterparty)throw new FinanceError('طرف حساب فعال و معتبر را دقیق انتخاب کنید.',409);}
  if(before)values[3]=before.counterparty;else if(selectedCounterparty)values[3]=selectedCounterparty.name;
  values.push(receivedFlag(p.invoiceReceived,before?.invoice_received),selectedId||null);
 }
 const identityGuard=selectedCounterparty?' AND EXISTS(SELECT 1 FROM finance_counterparties WHERE id=? AND canonical_id=id AND is_active=1 AND version=?)':'',identityArgs=selectedCounterparty?[selectedCounterparty.id,selectedCounterparty.version]:[];
 const after=Object.fromEntries(columns.map((c,i)=>[c,values[i]]));
 if(before&&!accountAction&&['debit','credit','transaction_date'].some(c=>before[c]!==after[c])&&!text(p,'reason')){
  const sourceAccount=!tehranAction?await d1.prepare('SELECT account_type FROM finance_accounts WHERE id=?').bind(before.account_id).first<Row>():null;
  const targetAccount=sourceAccount?.account_type==='petty_cash'?await d1.prepare('SELECT account_type FROM finance_accounts WHERE id=?').bind(after.account_id).first<Row>():null;
  if(sourceAccount?.account_type!=='petty_cash'||targetAccount?.account_type!=='petty_cash')throw new FinanceError('دلیل تغییر مبلغ یا تاریخ الزامی است.');
 }
 const auditId='AUD-'+crypto.randomUUID();
 const auditArgs=[auditId,'finance',accountAction?(update?'update_account':'create_account'):(update?'update_transaction':'create_transaction'),accountAction?'finance_account':'finance_transaction',id,accountAction?'ذخیره تعریف حساب مالی':text(p,'reason')||'ذخیره گردش مالی',JSON.stringify(before||{}),JSON.stringify(after),user.id,user.displayName];
 const auditInsert='INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)';
 if(before){
  const accountGuard=!accountAction && !tehranAction && before.account_id!==values[0];
  const categoryGuard=!accountAction&&!tehranAction&&before.category!==values[5]&&values[5]!=='';
  const where=['id=?',...(!accountAction?[activeSql()]:[]),...columns.map(c=>`${c} IS ?`),...(categoryGuard?["EXISTS(SELECT 1 FROM master_definitions WHERE category='finance_expense_category' AND name=? AND is_active=1)"]:[]),...(accountGuard?['EXISTS(SELECT 1 FROM finance_accounts WHERE id=? AND is_active=1)']:[]),...(transactionAccountType?['EXISTS(SELECT 1 FROM finance_accounts WHERE id=? AND account_type=?)']:[])].join(' AND ');
  const expected=[id,...columns.map(c=>before[c]),...(categoryGuard?[values[5]]:[]),...(accountGuard?[values[0]]:[]),...(transactionAccountType?[values[0],transactionAccountType]:[])];
  const results=await d1.batch([
   d1.prepare(`${auditInsert} SELECT ?,?,?,?,?,?,?,?,?,? FROM ${table} WHERE ${where}`).bind(...auditArgs,...expected),
   d1.prepare(`UPDATE ${table} SET ${columns.map(c=>`${c}=?`).join(',')}${accountAction?',updated_at=CURRENT_TIMESTAMP':''} WHERE ${where} AND EXISTS(SELECT 1 FROM audit_events WHERE id=?)`).bind(...values,...expected,auditId)]);
  if(!results[1].meta.changes)throw new FinanceError('هم‌زمان اطلاعات تغییر کرده است؛ فهرست را تازه کنید.',409);
 }else{
  const results=await d1.batch([
   d1.prepare(`INSERT INTO ${table}(id,${columns.join(',')},created_by_user_id,created_by_name) SELECT ${Array(columns.length+3).fill('?').join(',')} ${accountAction||tehranAction?'WHERE 1=1':"WHERE EXISTS(SELECT 1 FROM finance_accounts WHERE id=? AND is_active=1 AND account_type=?) AND (?='' OR EXISTS(SELECT 1 FROM master_definitions WHERE category='finance_expense_category' AND name=? AND is_active=1))"}${identityGuard}`).bind(id,...values,user.id,user.displayName,...(accountAction||tehranAction?[]:[values[0],transactionAccountType,values[5],values[5]]),...identityArgs),
   d1.prepare(`${auditInsert} SELECT ?,?,?,?,?,?,?,?,?,? WHERE changes()=1`).bind(...auditArgs)]);
  if(!results[0].meta.changes)throw new FinanceError('حساب دیگر فعال نیست؛ فهرست را تازه کنید.',409);
 }
 return Response.json({...await listData(d1,text(p,'ledgerAccountId'),await hasRolePermission(user,'finance','edit')),documentId:id});
}catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(e);}}
