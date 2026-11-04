import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {monthlyFixture,monthlyInput} from './fixtures/monthly-product-api.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));

test('AUD07 actual monthly and scoped tables warn only from known order counts, with true tiny surplus at1440/390',{timeout:120000},async()=>{
 const f=monthlyFixture(),ids=[],writes=[],out='output/9aw-156-20261103';mkdirSync(out,{recursive:true});
 for(let i=0;i<4;i++){const result=await f.post(monthlyInput({targetCount:100000}));assert.equal(result.status,201);ids.push((await result.json()).plan.id);}
 const insert=f.raw.prepare(`INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,target_count,work_date,responsible_name,created_by_user_id,created_by_name,status) VALUES(?,?,?,'SYN','synthetic','SYN-RA',1,100000,'2026-10-23','synthetic','synthetic','synthetic',?)`);
 for(const [id,plan,status] of [['CANCELLED',ids[1],'cancelled'],['ONE',ids[2],'released'],['MULTI1',ids[3],'released'],['MULTI2',ids[3],'completed']])insert.run(id,id,plan,status);
 f.raw.prepare(`INSERT INTO workflow_records(id,plan_id,plan_code,work_order_code,product_name,created_by_user_id,created_by_name,form_type,result,work_date,accepted_count,repaired_count,scrap_count) VALUES('TINY',?,'SYN','ONE','synthetic','synthetic','synthetic','production','pending_qc','1405/08/01',100001,0,0)`).run(ids[2]);
 const plans=(await(await f.get()).json()).plans;
 const state=()=>JSON.stringify([f.raw.prepare('SELECT * FROM production_plans ORDER BY id').all(),f.raw.prepare('SELECT * FROM production_orders ORDER BY id').all(),f.raw.prepare('SELECT * FROM workflow_records ORDER BY id').all(),f.raw.prepare('SELECT * FROM user_notifications ORDER BY id').all()]);const before=state();
 const server=await createServer({configFile:false,root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:out+'/vite-aud07',plugins:[react(),{name:'aud07-get-only-fixture',configureServer(server){server.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/api/'))return next();try{if(req.method!=='GET'){writes.push(req.method);throw Error('GET only');}const pathname=new URL(req.url,'http://synthetic.invalid').pathname;const result=pathname==='/api/production-kpis'?await f.kpi.GET(new Request('http://synthetic.invalid'+req.url,{headers:{Cookie:'bpa_session=SYN-owner'}})):pathname==='/api/production-progress'?Response.json({orders:[],unassigned:[],totalOrders:0,limit:200}):null;if(!result)throw Error('Unexpected API '+pathname);res.statusCode=result.status;res.setHeader('content-type','application/json');res.end(await result.text());}catch(error){res.statusCode=500;res.end(JSON.stringify({error:error.message}));}});}}],server:{host:'127.0.0.1',port:0,watch:{ignored:['**/output/**']}},optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']}});
 let browser;
 try{await server.listen();const base='http://127.0.0.1:'+server.httpServer.address().port;browser=await chromium.launch({channel:'chrome',headless:true});
  for(const width of [1440,390]){const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.addInitScript(value=>{window.auditPlanWarnings=value;},[...plans,{...plans[0],id:'UNKNOWN-ORDER-COUNT',productionOrderCount:undefined}]);
   await page.goto(base+'/tests/fixtures/monthly-product.html?period=1405/08');await page.locator('.scope-effective').waitFor();
   for(const [i,want] of [[0,1],[1,1],[2,0],[3,0]]){
    assert.equal(await page.locator(`[data-workbench-record="${ids[i]}"] [data-plan-order-warning]`).count(),want);
    assert.equal(await page.locator(`[data-plan-id="${ids[i]}"] [data-plan-order-warning]`).count(),want);
   }
   assert.equal(await page.locator('[data-workbench-record="UNKNOWN-ORDER-COUNT"] [data-plan-order-warning]').count(),0);
   for(const region of [page.getByRole('figure',{name:'پیشرفت هر برنامه نسبت به هدف خودش',exact:true}),page.getByRole('table',{name:'برنامه‌های دامنه',exact:true})]){
    const result=region.locator(`[data-plan-id="${ids[2]}"]`),surplus=result.locator('.scope-surplus-badge');
    assert.equal(await surplus.count(),1);assert.equal(await surplus.getAttribute('aria-label'),'هشدار: تولید از هدف برنامه بیشتر است');assert.match(await surplus.innerText(),/۰٫۰۰۱/);assert.equal(await result.getByRole('progressbar').getAttribute('aria-valuenow'),'100');
   }
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
   await page.screenshot({path:`${out}/aud07-${width}.png`,fullPage:true});
   await page.route('**/api/production-kpis?*',async route=>{const response=await route.fetch(),body=await response.json();delete body.plans.find(p=>p.id===ids[0]).product_lineage;await route.fulfill({response,json:body});});
   await page.reload();await page.locator('.scope-effective').waitFor();assert.equal(await page.locator(`[data-plan-id="${ids[0]}"] [data-plan-order-warning]`).count(),0,'missing lineage metadata is unknown, never a zero-order claim');
   assert.equal(await page.locator(`[data-plan-id="${ids[1]}"] [data-plan-order-warning]`).count(),1,'known cancelled-only lineage still warns');
   await page.close();
  }
  assert.deepEqual(writes,[]);assert.equal(state(),before);
 }finally{await browser?.close();await server.close();f.close();}
});
