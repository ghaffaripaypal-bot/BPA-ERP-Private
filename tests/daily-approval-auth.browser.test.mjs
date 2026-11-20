import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {dailyApprovalFixture} from './fixtures/daily-approval-auth-api.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');

for(const width of [1440,390])test(`recipient with role approval grant restores after override clear and opens two-way discussion at ${width}`,{timeout:120000},async()=>{
 const f=await dailyApprovalFixture({approval:1});let server,browser;
 try{
  server=await createServer({root,configFile:false,cacheDir:`output/browser-fixture-cache/daily-approval-${process.pid}-${width}`,plugins:[react(),{name:'real-daily-test-api',configureServer(vite){vite.middlewares.use(async(req,res,next)=>{
   if(!req.url?.startsWith('/api/'))return next();
   try{
    let body='';for await(const part of req)body+=part;
    const request=new Request('http://local'+req.url,{method:req.method,headers:{cookie:req.headers.cookie||'','content-type':'application/json'},...(!['GET','HEAD'].includes(req.method)?{body}:{})});
    const url=new URL(request.url);
    const result=url.pathname==='/api/auth/me'?Response.json({user:await f.auth.getSessionUser(request)}):url.pathname==='/api/daily-reports'?await f.api[req.method](request):Response.json({error:'Fixture endpoint only'},{status:404});
    res.writeHead(result.status,{'content-type':'application/json','cache-control':'private, no-store'});res.end(await result.text());
   }catch(error){res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:error.message}));}
  });}}],css:{postcss:{plugins:[]}},optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});
  await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.context().addCookies([{name:'bpa_session',value:'DAILY-SESSION-owner',url:origin}]);
  f.override('owner',{approve:0});await page.goto(origin+'/tests/fixtures/daily-approval-auth.html');
  await page.locator('.dr-report-list button').filter({hasText:'گزارش ساختگی همکار'}).click();
  await page.getByRole('heading',{name:'گزارش ساختگی همکار',exact:true}).waitFor();
  const approve=page.getByRole('button',{name:'تأیید بررسی و ارسال پاسخ',exact:true});assert.equal(await approve.count(),0);
  const before=f.snapshot();assert.equal((await f.post('owner',{action:'approve',id:'DAILY-REPORT',requestId:'browser-denied-review-0001'})).status,403);assert.equal(f.snapshot(),before);
  f.db.database.prepare("DELETE FROM user_permission_overrides WHERE user_id=? AND view_id='daily-reports'").run(f.actors.owner);
  await page.reload();await page.locator('.dr-report-list button').filter({hasText:'گزارش ساختگی همکار'}).click();await approve.waitFor();await approve.click();
  await page.locator('.dr-thread-compose textarea').waitFor();assert.equal(await page.locator('.dr-thread-compose textarea').isEnabled(),true);
  const staff=await browser.newPage({viewport:{width,height:1000}});staff.on('pageerror',e=>errors.push(e.message));
  await staff.context().addCookies([{name:'bpa_session',value:'DAILY-SESSION-staff',url:origin}]);
  await staff.goto(origin+'/tests/fixtures/daily-approval-auth.html');await staff.getByRole('button',{name:'گزارش‌های من',exact:true}).click();
  await staff.locator('.dr-report-list button').filter({hasText:'گزارش ساختگی همکار'}).click();
  await staff.locator('.dr-thread-compose textarea').fill('پاسخ آزمایشی همکار');await staff.locator('.dr-thread-compose button').click();await staff.getByText('پاسخ آزمایشی همکار',{exact:true}).waitFor();
  await page.getByRole('button',{name:'تازه‌سازی گفتگو',exact:true}).click();await page.getByText('پاسخ آزمایشی همکار',{exact:true}).waitFor();
  await page.locator('.dr-thread-compose textarea').fill('پاسخ آزمایشی مدیر');await page.locator('.dr-thread-compose button').click();
  await staff.getByRole('button',{name:'تازه‌سازی گفتگو',exact:true}).click();await staff.getByText('پاسخ آزمایشی مدیر',{exact:true}).waitFor();
  for(const table of ['daily_report_reviews','daily_report_review_bands','access_operation_grants'])assert.equal(f.db.database.prepare('SELECT count(*) n FROM '+table).get().n,0);
  assert.equal(f.db.database.prepare('SELECT count(*) n FROM daily_report_approvals').get().n,1);
  assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await mkdir('output/daily-approval-028-20261104',{recursive:true});await page.screenshot({path:`output/daily-approval-028-20261104/owner-${width}.png`,fullPage:true});await staff.screenshot({path:`output/daily-approval-028-20261104/staff-${width}.png`,fullPage:true});
 }finally{await browser?.close();await server?.close();f.close();}
});
