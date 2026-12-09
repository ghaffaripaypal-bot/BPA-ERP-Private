import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { setup } from './helpers/production-supply-db.mjs';

const require = createRequire(import.meta.url);
const {build} = require(require.resolve('esbuild',{paths:[dirname(require.resolve('wrangler/package.json'))]}));
const route = new URL('../app/server/erp-assistant-global-read.ts',import.meta.url);
const output = await build({stdin:{contents:`export * from './erp-assistant-global-read.ts';
  export * from './erp-assistant-response.ts';
  export * from './erp-assistant-history.ts';
  export * from './erp-assistant-access.ts';
  export * from './erp-assistant-account.ts';
  export {requireSessionUser} from '../../db/auth';`,resolveDir:dirname(fileURLToPath(route))},bundle:true,write:false,platform:'node',format:'cjs',
  external:['cloudflare:workers']});

function fixture(t) {
  const { sql, db: reads } = setup();
  t.after(() => sql.close());
  const db = {
    prepare(query) {
      const statement = reads.prepare(query);
      return Object.assign(statement,{execute:()=>/^\s*SELECT\b/i.test(query) ? statement.all() : statement.run()});
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results=[];
        for (const statement of statements) results.push(await statement.execute());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
  sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES
    ('A','fixture-a','حساب نمونه','نقش موجودی',1),('B','fixture-b','حساب دیگر','نقش دیگر',1);
    INSERT INTO app_sessions(id,user_id,expires_at,revoked_at) VALUES ('a','A','2099-01-01',''),('b','B','2099-01-01','');
    INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id) VALUES
    ('F','WH-FIN','انبار محصول نهایی','finished','A'),('PK','WH-PACK','انبار بسته‌بندی','packaging','A'),
    ('H','WH-HIDDEN','انبار محرمانه','general','B');
    UPDATE warehouses SET keeper_user_id='A' WHERE id='clean';
    UPDATE bom_lines SET catalog_item_id='C' WHERE id='L2';
    INSERT INTO products(id,code,name,family,variant) VALUES
    ('F23','PA-BF-23','فورسپس سایز ۲۳','فورسپس','۲۳'),('F18','PA-BF-18','فورسپس سایز ۱۸','فورسپس','۱۸');
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES ('CAT-FD96CD1D-2','PA-BF-23','فورسپس سایز ۲۳','عدد');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,lot_number,unit,current_qty) VALUES
    ('F-1','F','CAT-FD96CD1D-2','فورسپس سایز ۲۳','LOT-1','عدد',4),
    ('F-2','F','CAT-FD96CD1D-2','فورسپس سایز ۲۳','LOT-2','عدد',6),
    ('F-UNLINKED','F','','فورسپس سایز ۲۳','LOT-3','عدد',69),
    ('B-1','PK','CAT-FD96CD1D-2','فورسپس سایز ۲۳','LOT-1','عدد',16),
    ('H-1','H','CAT-FD96CD1D-2','فورسپس سایز ۲۳','LOT-1','عدد',200);
    INSERT INTO personnel(id,personnel_no,full_name) VALUES ('P-A','TEST-A','پرسنل خودی'),('P-B','TEST-B','پرسنل محرمانه');
    INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES ('A','P-A','fixture'),('B','P-B','fixture');
    INSERT INTO finance_accounts(id,account_type,name,created_by_user_id,created_by_name,iban) VALUES
    ('A-CASH','petty_cash','تنخواه خودی','A','آزمایشی','SECRET-IBAN'),('B-CASH','petty_cash','تنخواه محرمانه','B','آزمایشی','SECRET-IBAN');
    INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,category,credit,entry_source,created_by_user_id,created_by_name) VALUES
    ('TX','A-CASH','1405/08/01','payment','لوازم نمونه',30,'account','A','آزمایشی');
    INSERT INTO payroll_entries(id,period_label,personnel_id,personnel_name,base_salary,gross_pay,total_deductions,net_pay,notes,created_by_user_id,created_by_name) VALUES
    ('PAY','1405/08','P-A','پرسنل خودی',100,125,12,113,'PRIVATE-NOTE','A','آزمایشی');
    INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_category,leave_date,leave_end_date,minutes,status,notes,created_by_user_id,created_by_name)
    VALUES('LEAVE','P-A','پرسنل خودی','hourly','annual','1405/08/15','1405/08/15',60,'registered','PRIVATE-NOTE','A','آزمایشی');
    INSERT INTO master_definitions(id,code,name,category) VALUES('M','ML-DISC','قالب دیسک','mold'),
    ('FIN-CAT','FIN-CAT','لوازم نمونه','finance_expense_category');`);
  const role=sql.prepare("INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES(?,'نقش موجودی',?,1)");
  for (const view of ['warehouse','warehouse:stock','warehouse:catalog','bom','finance','leave','master-definitions']) role.run(view,view);
  sql.exec('PRAGMA query_only=ON');
  const loaded = {exports:{}};
  new Function('require','module','exports',output.outputFiles[0].text)(name=>name==='cloudflare:workers'?{env:{DB:db}}:require(name),loaded,loaded.exports);
  const request = key => new Request('https://erp.example.test/api/erp-assistant',{headers:{cookie:`bpa_session=${key}`}});
  function change(statement) {
    sql.exec('PRAGMA query_only=OFF');
    try { sql.exec(statement); } finally { sql.exec('PRAGMA query_only=ON'); }
  }
  loaded.exports.registerSyntheticAssistantAccount('A');
  loaded.exports.registerSyntheticAssistantAccount('B');
  return { api:loaded.exports, request, change, sql };
}

test('stock sums physical rows in the allowed warehouses by stage and unit', async t => {
  const {api,request,change}=fixture(t);
  const result=await api.readAssistantGlobalTool(request('a'),'warehouse_stock_summary',{kind:'products',code:'PA-BF-23'});
  assert.deepEqual(result.output.data.totals.map(({stage,unit,quantity})=>[stage,unit,quantity]),[['finished','عدد',10],['bulk','عدد',16]]);
  assert.equal(result.output.data.stockRows,3);
  assert.doesNotMatch(JSON.stringify(result.output),/محرمانه|"quantity":(?:200|69)[,}]/);
  const absent=await api.readAssistantGlobalTool(request('a'),'warehouse_stock_summary',{kind:'products',code:'PA-BF-18'});
  assert.equal(absent.output.data.stockState,'no-linked-rows');
  assert.deepEqual(absent.output.data.totals,[]);
  const component=await api.readAssistantGlobalTool(request('a'),'warehouse_stock_summary',{kind:'inventory-catalog',code:'ET-REAL'});
  assert.deepEqual(component.output.data.totals.map(({stage,unit,quantity})=>[stage,unit,quantity]),[['unclassified','عدد',100]]);
  change("UPDATE warehouses SET keeper_user_id='B' WHERE id='PK'");
  assert.equal(await api.recheckAssistantGlobalSpec(request('a'),result.access),false);
});

test('a dedicated summary export stays within the current inventory readers and format grants',async t=>{
  const {api,request,change}=fixture(t),scope='warehouse:inventory-output';
  const query={kind:'products',code:'PA-BF-23'};
  const read=()=>api.readAssistantGlobalTool(request('a'),'warehouse_stock_summary',query,['xlsx','pdf']);
  assert.deepEqual((await read()).formats,[]);
  change(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('A','${scope}',1,0,0,0,'test');
    INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed) VALUES('user','A','${scope}','export',1);`);
  const fresh=await read();assert.deepEqual(fresh.formats,['xlsx']);
  const report=await api.loadAssistantGlobalStockReport(request('a'),fresh.access,'xlsx');
  assert.doesNotMatch(JSON.stringify(report.rows),/محرمانه|"quantity":200[},]/);
  assert.equal(await api.recheckAssistantGlobalSpec(request('a'),fresh.access,'print'),false);
  assert.equal(await api.recheckAssistantGlobalSpec(request('b'),fresh.access,'export'),false);
  change("UPDATE role_permissions SET can_view=0 WHERE role_title='نقش موجودی' AND view_id='warehouse:stock'");
  assert.equal(await api.recheckAssistantGlobalSpec(request('a'),fresh.access,'export'),false);
});

test('discovery resolves transliterated aliases, reports ambiguous family and scopes sensitive candidates', async t => {
  const {api,request,change}=fixture(t);
  const read = (query,kinds) => api.readAssistantGlobalTool(request('a'),'erp_search',{query,kinds});
  const products=await read('فورسپس',['products']);
  assert.deepEqual(products.output.data.matches.map(item=>item.code),['PA-BF-18','PA-BF-23']);
  const alias=await read('10e2ghulu',['products']);
  assert.equal(alias.output.data.matches[0].code,'BPD-10');
  assert.equal(alias.output.data.relations[0].relation,'active-bom-component');
  assert.equal(alias.output.data.relations[0].itemCode,'ET-REAL');
  assert.deepEqual((await read('قالب دیسک',['master-definitions'])).output.data.matches.map(item=>item.code),['ML-DISC']);
  const sensitive=await read('خودی',['finance-accounts','leave-people']);
  assert.deepEqual(sensitive.output.data.matches.map(item=>item.id).sort(),['A-CASH','P-A']);
  assert.doesNotMatch(JSON.stringify(sensitive.output),/SECRET-IBAN|محرمانه/);
  const restricted=await read('محرمانه',['finance-accounts','leave-people','warehouses']);
  assert.deepEqual(restricted.output.data.matches,[]);
  change("DELETE FROM role_permissions WHERE view_id='finance' AND role_title='نقش موجودی'");
  assert.equal(await api.recheckAssistantGlobalSpec(request('a'),sensitive.access),false);
});

async function ask(api, question, respond, mode = 'auto') {
  const origin='https://erp.example.test';
  const handler=api.createErpAssistantRoutes(typeof respond==='function'?{respond}:respond,{reserve:async()=>{}});
  const response=await handler.POST(new Request(origin+'/api/erp-assistant',{
    method:'POST',headers:{origin,cookie:'bpa_session=a','content-type':'application/json'},body:JSON.stringify({question,mode}),
  }));
  assert.equal(response.status,200);
  return (await response.text()).trim().split('\n').map(JSON.parse);
}

test('named stock binds the exact product and warehouse without a planner', async t => {
  const {api,change}=fixture(t);
  const unused = () => { throw new Error('Named stock should not require planner selection'); };
  for (const question of [
    'موجودی فورسپس سایز ۲۳ در انبار محصول نهایی چقدر است؟',
    'مانده PA-BF-23 در انبار WH-FIN چقدره؟',
    'موجودی PA-BF-23 در انبار WH-FIN امروز چقدر است؟',
  ]) {
    const frames=await ask(api,question,unused);
    assert.deepEqual(frames.map(frame=>frame.type),['source','delta','done']);
    assert.equal(frames[0].source.href,'/?view=warehouse&section=stock&stockWarehouse=F');
    assert.match(frames[1].text,/انبار محصول نهایی · فورسپس سایز ۲۳ · ۱۰ عدد/);
    assert.doesNotMatch(frames[1].text,/۱۶ عدد|۶۹ عدد|۲۰۰ عدد|محرمانه/);
  }
  for (const question of [
    'موجودی PA-BF-23 در انبار WH-FIN در هفتهٔ گذشته چقدر است؟',
    'موجودی PA-BF-23 در انبار WH-FIN در تاریخ ۱۴۰۵/۰۹/۰۱ چقدر بود؟',
  ]) {
    const past=await ask(api,question,unused);
    assert.deepEqual(past.map(frame=>frame.type),['delta','done']);
    assert.match(past[0].text,/ماندهٔ تاریخی/);
    assert.doesNotMatch(past[0].text,/۱۰ عدد/);
  }
  const hidden=await ask(api,'موجودی PA-BF-23 در انبار WH-HIDDEN چقدر است؟',unused);
  assert.deepEqual(hidden.map(frame=>frame.type),['delta','done']);
  assert.doesNotMatch(hidden[0].text,/محرمانه|۲۰۰ عدد/);

  change(`INSERT INTO erp_assistant_aliases(owner_user_id,alias_key,alias,alias_id,target_kind,target_id)
    VALUES('A','قطعه تست','قطعه تست','9e55c1bf-ad54-471f-8895-10d6059826b4','inventory-catalog','CAT-FD96CD1D-2');`);
  const byAlias=await ask(api,'موجودی قطعه تست در انبار محصول نهایی چقدر است؟',unused);
  assert.equal(byAlias[0].type,'source');
  assert.match(byAlias[1].text,/انبار محصول نهایی · فورسپس سایز ۲۳ · ۱۰ عدد/);

  change(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number)
    VALUES ('LEGACY-1','F','','قطعه بدون شناسنامه','عدد',17,'DEMO-LEGACY');`);
  const legacy=await ask(api,'موجودی قطعه بدون شناسنامه در انبار محصول نهایی چقدر است؟',unused);
  assert.match(legacy[1].text,/۱۷ عدد/);
  assert.equal(legacy[0].type,'source');

  change(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES ('DUP','DEMO-DUP','فورسپس سايز ۲۳','عدد');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number)
      VALUES ('AMBIGUOUS','F','DUP','فورسپس سایز ۲۳','عدد',99,'DEMO-DUP-LOT');`);
  const ambiguous=await ask(api,'موجودی فورسپس سایز ۲۳ در انبار محصول نهایی چقدر است؟',unused);
  assert.deepEqual(ambiguous.map(frame=>frame.type),['delta','done']);
  assert.match(ambiguous[0].text,/کد دقیق کالا/);
  assert.doesNotMatch(ambiguous[0].text,/۱۰ عدد|۹۹ عدد/);
});

test('named stock rechecks the selected warehouse after emitting the source', async t=>{
  const {api,change}=fixture(t);
  const gateway=api.createErpAssistantRoutes({
    respond(){throw new Error('Named stock should not require planner selection');},
  },{reserve:async()=>{}});
  const origin='https://erp.example.test';
  const response=await gateway.POST(new Request(origin+'/api/erp-assistant',{
    method:'POST',headers:{origin,cookie:'bpa_session=a','content-type':'application/json'},
    body:JSON.stringify({question:'موجودی PA-BF-23 در انبار WH-FIN چقدر است؟',mode:'auto'}),
  }));
  const stream=response.body.getReader(),decoder=new TextDecoder();
  assert.equal(JSON.parse(decoder.decode((await stream.read()).value)).type,'source');
  change("UPDATE warehouses SET keeper_user_id='B' WHERE id='F'");
  const denied=JSON.parse(decoder.decode((await stream.read()).value));
  assert.equal(denied.error?.code,'ACCESS_DENIED');
  await stream.cancel();
});

test('a report cannot substitute an unrelated authorized report or a discovery result', async t => {
  const {api,change}=fixture(t);
  change("INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES('chart-view','نقش موجودی','org-chart',1)");
  const frames=await ask(api,'خلاصه مرخصی پرسنل خودی را بررسی کن',async function* ({tools}) {
    assert.ok(tools.find(tool=>tool.name==='workspace_report')?.parameters.properties.resource.enum.includes('org-chart'));
    yield {type:'tool',name:'workspace_report',args:{resource:'org-chart',filters:{}}};
    yield {type:'tool',name:'erp_search',args:{query:'قالب دیسک',kinds:['master-definitions']}};
    yield {type:'delta',text:'مرخصی: ۹۹۹ ساعت.'};
  });
  assert.deepEqual(frames.map(frame=>frame.type),['delta','done']);
  assert.match(frames[0].text,/مرخصی/);
  assert.doesNotMatch(frames[0].text,/چارت|قالب دیسک|۹۹۹|ردیف منطبقی/);
});

test('a tool-free planner reply cannot promote a leave fact to general conversation', async t => {
  const {api}=fixture(t);
  const frames=await ask(api,'خلاصه مرخصی پرسنل خودی را بررسی کن',{
    conversational:true,
    async converse(_question,_controls,purpose) {
      return purpose==='intent' ? 'conversation' : 'مانده مرخصی ۹۹۹ ساعت است.';
    },
    async *respond() { yield {type:'delta',text:'مانده مرخصی ۹۹۹ ساعت است.'}; },
  });
  assert.deepEqual(frames.map(frame=>frame.type),['delta','done']);
  assert.match(frames[0].text,/مرخصی/);
  assert.doesNotMatch(frames[0].text,/۹۹۹/);
});

test('a packaging warehouse qualifies a stock report without admitting packaging records', async t => {
  const {api,change}=fixture(t);
  change("INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES('packing','نقش موجودی','packaging:batches',1)");
  const frames=await ask(api,'موجودی فورسپس سایز ۲۳ در انبار محصول نهایی و انبار بسته‌بندی را مقایسه کن',async function* () {
    const wrong=yield {type:'tool',name:'operational_report',args:{resource:'packaging-batches'}};
    assert.equal(wrong.data.status,'REPORT_TOPIC_MISMATCH');
    yield {type:'tool',name:'warehouse_stock_summary',args:{kind:'products',code:'PA-BF-23'}};
  });
  assert.deepEqual(frames.map(frame=>frame.type),['source','delta','done']);
  assert.match(frames[1].text,/۱۰ عدد[\s\S]*۱۶ عدد/);
});

test('an available discovery round can recover a wrong report choice for unseen stock phrasing', async t => {
  const {api}=fixture(t);
  const frames=await ask(api,'از فورسپس ۲۳ روی هم چقدر جنس مونده؟',async function* ({tools,toolBudget,allowGeneral}) {
    assert.ok(tools.some(item=>item.name==='operational_report'));
    assert.equal(toolBudget,5);
    assert.equal(allowGeneral,false);
    const bad=yield {type:'tool',name:'warehouse_stock_summary',args:{kind:'products',code:'NOPE-GUESS'}};
    assert.deepEqual(bad.data,{status:'SELECTION_NOT_FOUND',retry:true});
    const found=yield {type:'tool',name:'erp_search',args:{query:'فورسپس۲۳',kinds:['products']}};
    assert.equal(found.data.matches.length,1);
    const [{kind,code}]=found.data.matches;
    const snapshot=yield {type:'tool',name:'warehouse_stock_summary',args:{kind,code}};
    assert.deepEqual(snapshot.data.totals.map(row=>row.quantity),[10,16]);
    yield {type:'delta',text:'۱۰ عدد محصول نهایی و ۱۶ عدد فله در انبارهای مجاز.'};
  });
  assert.equal(frames.at(-1).mode,'erp');
  assert.ok(frames.some(frame=>frame.type==='source' && frame.source.href==='/?view=warehouse&section=stock'));
  assert.ok(frames.some(frame=>frame.type==='delta' && /محصول نهایی[\s\S]*فله/.test(frame.text)));
});

test('an external document cannot be combined with a permitted ERP lookup',async t=>{
  const {api}=fixture(t);
  const id=crypto.randomUUID(),origin='https://erp.example.test';
  let calls=0;
  const gateway=api.createErpAssistantRoutes({respond(){calls++;throw Error('unexpected provider');}},{reserve:async()=>{calls++;}});
  const response=await gateway.POST(new Request(origin+'/api/erp-assistant',{
    method:'POST',headers:{origin,cookie:'bpa_session=a','content-type':'application/json'},
    body:JSON.stringify({mode:'auto',requestId:id,imageId:id,question:'این پرونده را با ثبت‌های مربوط به همین نام تطبیق بده'}),
  }));
  assert.equal(response.status,400);
  assert.equal((await response.json()).error.code,'EXTERNAL_FILE_DISABLED');
  assert.equal(calls,0);
});

test('Tehran monthly cardex uses the canonical signed report and preserves unknown QC totals', async t => {
  const {api,change}=fixture(t);
  change("INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES('reports','نقش موجودی','reports',1)");
  const frames=await ask(api,'خلاصه مصرف کاردکس تهران ۱۴۰۵/۰۸',async function* ({tools}) {
    const known=tools.find(tool=>tool.name==='workspace_report');
    assert.ok(known.parameters.properties.resource.enum.includes('tehran-monthly-cardex'));
    const ledger=yield {type:'tool',name:'workspace_report',args:{resource:'tehran-monthly-cardex',filters:{month:'۱۴۰۵/۰۸'}}};
    assert.deepEqual(ledger.data.rows.map(({material,monthlyWaste,consumptionFinal})=>[material,monthlyWaste,consumptionFinal]),
      [['PC',null,null],['ABS',null,null]]);
    yield {type:'delta',text:'ضایعات نهایی ماهانه در گزارش ثبت نشده است.'};
  });
  assert.equal(frames.at(-1).type,'done');
  assert.ok(frames.some(frame=>frame.type==='source' && frame.source.href==='/?view=reports&report=tehran'));
  change("DELETE FROM role_permissions WHERE id='reports'");
  const denied=await ask(api,'کاردکس تهران ۱۴۰۵/۰۸',async function* ({tools}) {
    assert.ok(!tools.find(tool=>tool.name==='workspace_report').parameters.properties.resource.enum.includes('tehran-monthly-cardex'));
    yield {type:'tool',name:'workspace_report',args:{resource:'tehran-monthly-cardex',filters:{month:'1405/08'}}};
  });
  assert.deepEqual(denied.map(({type})=>type),['error']);
  assert.equal(denied[0].error.code,'ACCESS_DENIED');
});

test('named finance, payroll and leave reads combine scoped identities without exposing row secrets', async t => {
  const {api,change}=fixture(t);
  change("INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES('payroll','نقش موجودی','payroll',1)");
  const frames=await ask(api,'این ماه تنخواه خودی، حقوق و مرخصی پرسنل خودی را از ERP بخوان',async function* ({tools}) {
    assert.ok(tools.some(item=>item.name==='sensitive_report'));
    const people=yield {type:'tool',name:'erp_search',args:{query:'پرسنل خودی',kinds:['leave-people','payroll-people']}};
    assert.deepEqual(people.data.matches.map(row=>row.id),['P-A','P-A']);
    const accounts=yield {type:'tool',name:'erp_search',args:{query:'تنخواه خودی',kinds:['finance-accounts']}};
    const from='1405/08/01',to='1405/08/30';
    const finance=yield {type:'tool',name:'sensitive_report',args:{dataset:'finance_ledger',accountId:accounts.data.matches[0].id,from,to}};
    assert.equal(finance.data.rows[0].credit,30);
    const payroll=yield {type:'tool',name:'sensitive_report',args:{dataset:'payroll_period',personnelId:people.data.matches[0].id,period:'1405/08'}};
    assert.equal(payroll.data.rows[0].net,113);
    const leave=yield {type:'tool',name:'sensitive_report',args:{dataset:'leave_window',personnelId:people.data.matches[0].id,from,to}};
    assert.equal(leave.data.rows[0].minutes,60);
    assert.doesNotMatch(JSON.stringify({finance,payroll,leave}),/PRIVATE|SECRET/);
    yield {type:'delta',text:'سه گزارش از منابع مجاز خوانده شد.'};
  },'erp');
  assert.equal(frames.at(-1).type,'done');
});

test('saved discovery evidence is reauthorized when a finance grant changes', async t => {
  const {api,request,change,sql}=fixture(t);
  sql.exec('PRAGMA query_only=OFF');
  const origin='https://erp.example.test';
  const gateway=api.createErpAssistantRoutes({async *respond() {
    const search=yield {type:'tool',name:'erp_search',args:{query:'تنخواه خودی',kinds:['finance-accounts']}};
    assert.equal(search.data.matches[0].id,'A-CASH');
    yield {type:'delta',text:'حساب تنخواه خودی موجود است.'};
  }},{reserve:async()=>{}},30000,{begin:api.beginAssistantTurn,complete:api.completeAssistantTurn,fail:api.failAssistantTurn});
  const send=()=>gateway.POST(new Request(origin+'/api/erp-assistant',{
    method:'POST',headers:{origin,cookie:'bpa_session=a','content-type':'application/json'},
    body:JSON.stringify({mode:'auto',requestId:'aacc7283-88d0-4184-b100-892ffecc30fb',question:'نام تنخواه خودی را پیدا کن'}),
  }));
  const read=async()=>api.readAssistantHistory('A',null,null,null,
    await api.assistantAccessFingerprint(await api.requireSessionUser(request('a'))),request('a'));
  const output=await (await send()).text();
  assert.match(output,/"type":"done"/);
  assert.match((await read()).turns[0].answer,/تنخواه خودی/);
  change("DELETE FROM role_permissions WHERE view_id='finance' AND role_title='نقش موجودی'");
  const hidden=(await read()).turns[0];
  assert.equal(hidden.answer,null);
  assert.equal(hidden.redacted,true);
  assert.deepEqual(hidden.sources,[]);
});
