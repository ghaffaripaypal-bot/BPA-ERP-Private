import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const out=path.join(root,'output/reports-apk4/final-report-qa');fs.mkdirSync(out,{recursive:true});
const {chromium}=await import('playwright').catch(()=>import(pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
const report=path.join(root,'docs/operations/reports-apk4-20261029.html');
const data=JSON.parse(fs.readFileSync(path.join(root,'output/reports-apk4/final-report-data.json'),'utf8'));
const proof={sourceCommit:data.source,report,offline:true,viewports:[],localLinks:[],createdAt:new Date().toISOString()};
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:1000}});await context.setOffline(true);
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(report).href);await page.evaluate(()=>document.fonts.ready);
  const state=await page.evaluate(()=>({direction:getComputedStyle(document.body).direction,font:getComputedStyle(document.body).fontFamily,visibleFontFamilies:[...new Set([...document.body.querySelectorAll('*')].filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden').map(el=>getComputedStyle(el).fontFamily))],fontLoaded:[...document.fonts].some(f=>f.family==='Vazir'&&f.status==='loaded'),fits:document.documentElement.scrollWidth<=innerWidth,sections:document.querySelectorAll('main>section').length,hasPending:document.body.innerText.includes('PENDING'),hasTemplateToken:document.body.innerText.includes('{{BPA_REPORT_')}));
  assert.equal(state.direction,'rtl');assert.ok(state.visibleFontFamilies.every(value=>value.includes('Vazir')),'Every visible report element must use Vazir');assert.equal(state.fontLoaded,true,'Offline Vazir must load');assert.equal(state.fits,true);assert.equal(state.hasPending,false);assert.equal(state.hasTemplateToken,false);assert.deepEqual(errors,[]);const visibleText=await page.locator('body').textContent();assert.ok(visibleText.includes(data.source));assert.ok(visibleText.includes(data.codeCommit));const normalizeText=value=>value.replace(/\s+/g,' ').trim();for(const item of data.skips){assert.ok(normalizeText(visibleText).includes(normalizeText(item.file)),'Missing skipped-test label: '+item.file);assert.ok(normalizeText(visibleText).includes(normalizeText(item.reason)),'Missing skip reason: '+item.reason);}
  await page.screenshot({path:path.join(out,`header-${width}.png`)});
  await page.locator('#decisions').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,`decisions-${width}.png`)});
  const hrefs=await page.locator('a[href]').evaluateAll(nodes=>nodes.map(a=>a.href));
  if(width===1440)for(const href of [...new Set(hrefs)])if(href.startsWith('file:')){
   const target=new URL(href);target.hash='';target.search='';const exists=fs.existsSync(fileURLToPath(target));assert.equal(exists,true,'Broken local link: '+href);proof.localLinks.push({href,exists});
  }
  await page.emulateMedia({media:'print'});await page.evaluate(()=>{dispatchEvent(new Event('beforeprint'));scrollTo(0,0)});
  const print=await page.evaluate(()=>({tables:document.querySelectorAll('table').length,openDetails:[...document.querySelectorAll('details')].every(x=>x.open),overflow:document.documentElement.scrollWidth>innerWidth}));
  assert.equal(print.openDetails,true);assert.equal(await page.locator('table:visible').count(),print.tables);
  await page.screenshot({path:path.join(out,`print-${width}.png`)});
  if(width===1440)await page.pdf({path:path.join(out,'final-report-print.pdf'),preferCSSPageSize:true,printBackground:true});
  proof.viewports.push({width,...state,print,errors});await context.close();
 }
 fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof,null,2));
}finally{await browser.close();}
