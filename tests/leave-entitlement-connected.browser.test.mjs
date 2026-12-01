import {factoryManager} from './fixtures/factory-hr-manager.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import ts from 'typescript';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
async function realApis(){
 const file=new URL('leave-privacy-api.test.mjs',import.meta.url);let support=fs.readFileSync(file,'utf8').split('\ntest(')[0];
 support=support.replace("const root=new URL('../',import.meta.url)",`const root=new URL(${JSON.stringify(new URL('../',import.meta.url).href)})`).replace("from 'typescript'",'from '+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 support=support.replace("'./fixtures/factory-hr-manager.mjs'",JSON.stringify(new URL('./fixtures/factory-hr-manager.mjs',file).href));
 const fixture=await import(data(support+'\nexport {fixture,api,adapter};export const sql=()=>db;export const setActor=value=>actor=value;\n// isolated '+crypto.randomUUID()));
 await fixture.fixture();
 const route=new URL('../app/api/leave-entitlement/route.ts',import.meta.url);let source=fs.readFileSync(route,'utf8')
  .replace('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__leavePrivacy.adapter;')))
  .replace('"../../../db/auth"',JSON.stringify(data('export const requireSessionUser=async()=>globalThis.__leavePrivacy.user;export const hasRolePermission=async(u,v,a="view")=>globalThis.__leavePrivacy.can(v,a);')))
  .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,route).href));
 const entitlement=await import(data(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
 return{...fixture,entitlement};
}
for(const width of [1440,390])test(`FIN14 actual payroll UI manual basis to SQLite and known/unknown approved leaves ${width}`,{timeout:180000},async()=>{
 const f=await realApis(),db=f.sql();
 const owner={id:'usr-milad-zamani',displayName:'مدیر آزمون',roleTitle:'آزمون',permissions:[{viewId:'admin:system-owner',canView:1},{viewId:'factory-manager',canView:1}]};
 const manager=factoryManager(db);
 const supervisor={id:'supervisor',displayName:'سرپرست',roleTitle:'آزمون'};
 f.setActor(owner);
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES
 ('usr-milad-zamani','owner','مدیر','آزمون'),('supervisor','supervisor','سرپرست','آزمون'),('factory-manager','manager','مدیر کارخانه','مدیر کارخانه');
 INSERT INTO personnel_leave_supervisors(personnel_id,supervisor_user_id,updated_by_user_id)
 VALUES('SELF','supervisor','test'),('OTHER','supervisor','test');`);
 const baseline=db.prepare('SELECT COUNT(*) n FROM personnel_leaves').get().n;
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 const out=process.env.BPA_BROWSER_ARTIFACT_ROOT||'output/finance-fin02-fin15/fin14/connected';fs.mkdirSync(out,{recursive:true});
 try{
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],responses=[];
  page.on('pageerror',e=>errors.push(e.message.slice(0,300)));
  await page.route('**/api/**',async route=>{try{
   const r=route.request(),url=new URL(r.url());if(url.pathname==='/api/master-definitions'){await route.fulfill({status:200,contentType:'application/json',body:'{"definitions":[]}'});return;}
   const api=url.pathname==='/api/payroll'?f.api:url.pathname==='/api/leave-entitlement'?f.entitlement:null;
   if(!api){errors.push('Unexpected local API '+url.pathname);await route.fulfill({status:404,contentType:'application/json',body:'{}'});return;}
   const response=await api[r.method()](new Request(r.url(),{method:r.method(),headers:{'Content-Type':'application/json'},...(r.method()==='POST'?{body:r.postData()}:{} )}));
   const body=await response.text();if(r.method()==='POST')responses.push({path:url.pathname,status:response.status,payload:JSON.parse(r.postData()),body:JSON.parse(body)});
   await route.fulfill({status:response.status,contentType:'application/json',body});
  }catch(e){errors.push(String(e).slice(0,300));await route.fulfill({status:500,contentType:'application/json',body:'{"error":"isolated test failure"}'});}});
  await page.goto(server.url+'/tests/fixtures/leave-entitlement-connected.html');
  const panel=page.locator('section[aria-label="مانده مرخصی"]');await panel.getByLabel('پرسنل مانده مرخصی').selectOption('SELF');await panel.getByText(/مانده نامشخص/).waitFor();
  await panel.getByRole('button',{name:'ویرایش مبنای دستی',exact:true}).click();
  for(const label of ['تاریخ مبنا','مانده افتتاحیه (دقیقه)','سهم سالانه (دقیقه)','انتقالی (دقیقه)'])assert.equal(await panel.getByLabel(label,{exact:true}).inputValue(),'','no invented initial '+label);
  await panel.getByLabel('تاریخ مبنا',{exact:true}).fill('۱۴۰۵/۰۷/۲۰');await panel.getByLabel('مانده افتتاحیه (دقیقه)',{exact:true}).fill('۶۰');await panel.getByLabel('سهم سالانه (دقیقه)',{exact:true}).fill('۰');await panel.getByLabel('انتقالی (دقیقه)',{exact:true}).fill('۰');await panel.getByRole('button',{name:'ذخیره مبنای دستی',exact:true}).click();
  await panel.getByText('مبنای دستی مانده ذخیره شد.',{exact:true}).waitFor();
  const policy=db.prepare("SELECT * FROM personnel_leave_entitlements WHERE personnel_id='SELF'").get();assert.equal(policy.opening_minutes,60);assert.equal(policy.annual_minutes,0);assert.equal(policy.carry_minutes,0);assert.equal(policy.effective_from,'1405/07/20');assert.equal(policy.revision,1);
  assert.equal(responses.find(r=>r.path==='/api/leave-entitlement').status,200);
  const form=page.locator('#payroll-leave-form');await form.locator('select[name=personnelId]').selectOption('SELF');await form.locator('input[name=notes]').fill('مازاد متصل آزمون');
  const saveResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/payroll'&&r.request().method()==='POST');await form.getByRole('button',{name:'ارسال درخواست مرخصی',exact:true}).click();await saveResponse;
  const approve=async note=>{
    const pending=responses.filter(r=>r.path==='/api/payroll').at(-1);
    assert.equal(pending.status,200);
    assert.equal(pending.body.operationSummary.status,'pending_supervisor');
    const id=pending.body.operationSummary.id;
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM personnel_leave_allocations WHERE leave_id=?').get(id).n,0);
    for(const [actor,label,status] of [[supervisor,'تأیید سرپرست','pending_manager'],[manager,'تأیید نهایی','registered']]){
      f.setActor(actor);await page.reload();
      const row=page.locator('.payroll-leave-history tbody tr').filter({hasText:note});
      await row.waitFor({state:'attached'});
      if(width===390)await row.getByRole('button',{name:'نمایش جزئیات',exact:true}).click();
      await row.getByRole('button',{name:label,exact:true}).click();
      const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/payroll'&&r.request().method()==='POST');
      await page.getByRole('dialog').getByRole('button',{name:'تأیید درخواست',exact:true}).click();
      assert.equal((await response).status(),200);
      assert.equal(responses.at(-1).body.operationSummary.status,status);
      assert.equal(db.prepare('SELECT status FROM personnel_leaves WHERE id=?').get(id).status,status);
      if(status==='pending_manager'){
        assert.equal(db.prepare('SELECT supervisor_user_id FROM personnel_leave_approvals WHERE leave_id=?').get(id).supervisor_user_id,supervisor.id);
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM personnel_leave_allocations WHERE leave_id=?').get(id).n,0);
      }
    }
    const result=responses.at(-1);
    f.setActor(owner);await page.reload();
    return result;
  };
  const saved=await approve('مازاد متصل آزمون');assert.equal(saved.status,200);assert.match(saved.body.operationSummary.warning,/بدون حقوق/);const row=saved.body.leaves.find(l=>l.id===saved.body.operationSummary.id);assert.equal(row.annualMinutes,60);assert.equal(row.unpaidMinutes,480);assert.equal(row.status,'registered');
  await page.locator('.payroll-leave-history').getByText('مازاد متصل آزمون',{exact:true}).waitFor({state:'attached'});
  const allocation=db.prepare('SELECT * FROM personnel_leave_allocations WHERE leave_id=?').get(row.id);assert.equal(allocation.unpaid_minutes,480);assert.equal(allocation.annual_minutes,60);assert.equal(db.prepare('SELECT COUNT(*) n FROM personnel_leaves').get().n,baseline+1);
  await form.locator('select[name=personnelId]').selectOption('OTHER');await form.locator('input[name=notes]').fill('مانده نامشخص متصل آزمون');const unknownResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/payroll'&&r.request().method()==='POST');await form.getByRole('button',{name:'ارسال درخواست مرخصی',exact:true}).click();await unknownResponse;
  const unknown=await approve('مانده نامشخص متصل آزمون');assert.equal(unknown.status,200);assert.match(unknown.body.operationSummary.warning,/نامشخص/);const unknownRow=unknown.body.leaves.find(l=>l.id===unknown.body.operationSummary.id);assert.equal(unknownRow.annualMinutes,null);assert.equal(unknownRow.unpaidMinutes,null);assert.equal(unknownRow.status,'registered');
  await page.locator('.payroll-leave-history').getByText('مانده نامشخص متصل آزمون',{exact:true}).waitFor({state:'attached'});
  await page.waitForFunction(()=>!document.querySelector('#payroll-leave-form fieldset').disabled);
  // content-visibility:auto intentionally leaves offscreen rows unpainted. Scroll
  // a real row into view and expand its detail fields before checking rendering.
  const history=page.locator('.payroll-leave-history');await history.getByRole('searchbox').fill('مازاد متصل آزمون');
  const knownCard=history.locator('tbody tr').filter({has:page.getByText('مازاد متصل آزمون',{exact:true})}).first();
  await knownCard.evaluate(el=>el.scrollIntoView({block:'center'}));await knownCard.locator('td[data-label="پرسنل"]').waitFor({state:'visible'});await knownCard.locator('td[data-label="بازه"]').waitFor({state:'visible'});
  await page.waitForFunction(expected=>{
   const card=[...document.querySelectorAll('.payroll-leave-history tbody tr')].find(el=>el.textContent.includes('مازاد متصل آزمون'));
   const date=card?.querySelector('td[data-label="بازه"]'),person=card?.querySelector('td[data-label="پرسنل"]');if(!date||!person)return false;
   const rect=date.getBoundingClientRect(),personRect=person.getBoundingClientRect();
   const ready=rect.top>=0&&rect.bottom<=innerHeight&&personRect.top>=0&&personRect.bottom<=innerHeight&&date.innerText.includes(expected)&&person.innerText.includes('خود');
   const signature=JSON.stringify([rect.top,rect.bottom,personRect.top,personRect.bottom]),previous=window.__leaveCardPaint;
   window.__leaveCardPaint={ready,signature};if(!ready)card.scrollIntoView({block:'center'});
   return ready&&previous?.ready&&previous.signature===signature;
  },row.leaveDate.replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]),{polling:'raf'});
  assert.match(await knownCard.locator('td[data-label="پرسنل"]').innerText(),/خود/);const visibleDate=row.leaveDate.replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);assert.match(await knownCard.locator('td[data-label="بازه"]').innerText(),new RegExp(visibleDate));
  if(width===390)await knownCard.getByRole('button',{name:'نمایش جزئیات',exact:true}).click();
  const unpaid=knownCard.getByText('بدون حقوق: ۴۸۰ دقیقه',{exact:true});await unpaid.waitFor({state:'visible'});assert.equal(await unpaid.isVisible(),true);
  await knownCard.screenshot({path:`${out}/painted-known-card-${width}.png`});await page.screenshot({path:`${out}/painted-history-viewport-${width}.png`});
  await panel.evaluate(el=>el.scrollIntoView({block:'center'}));await panel.getByLabel('پرسنل مانده مرخصی').selectOption('SELF');await panel.getByText('۱۴۰۵/۰۷/۲۰',{exact:true}).waitFor();
  await page.evaluate(()=>document.fonts.ready);assert.match(await panel.evaluate(el=>getComputedStyle(el).fontFamily),/BPA-Vazir/);assert.equal(await page.evaluate(()=>document.fonts.check('14px "BPA-Vazir"')),true);assert.equal(await panel.evaluate(el=>getComputedStyle(el).direction),'rtl');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:`${out}/manager-${width}.png`,fullPage:true});
  f.setActor({id:'employee',displayName:'فاطمه رستمی',roleTitle:'مدیر تولید'});await page.reload();await panel.getByLabel('پرسنل مانده مرخصی').waitFor();assert.deepEqual(await panel.getByLabel('پرسنل مانده مرخصی').locator('option').evaluateAll(options=>options.map(o=>o.value)),['SELF']);assert.equal(await panel.getByRole('button',{name:'ویرایش مبنای دستی',exact:true}).count(),0);assert.equal(await form.locator('select[name=personnelId] option[value=OTHER]').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:`${out}/own-${width}.png`,fullPage:true});assert.deepEqual(errors,[]);
  fs.writeFileSync(`${out}/evidence-${width}.json`,JSON.stringify({width,manualPolicy:policy,registeredKnown:{id:row.id,annualMinutes:row.annualMinutes,unpaidMinutes:row.unpaidMinutes},registeredUnknown:{id:unknownRow.id,annualMinutes:unknownRow.annualMinutes,unpaidMinutes:unknownRow.unpaidMinutes},ownOptions:['SELF'],errors},null,2));
 }catch(error){throw Error(String(error.message||error).slice(0,1600));}finally{await browser.close();await server.close();db.close();delete globalThis.__leavePrivacy;}
});
