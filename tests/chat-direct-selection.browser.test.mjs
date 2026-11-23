import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
for (const width of [1440,390]) test('opening a direct room survives an older inbox refresh and permits retry '+width, {timeout:90000}, async t=>{
  const external=process.env.BPA_BROWSER_ORIGIN;
  if(external && new URL(external).hostname!=='127.0.0.1') throw Error('Local fixture only');
  const server=external ? null : await createServer({configFile:fileURLToPath(new URL('./fixtures/chat-discussion-vite.config.mjs',import.meta.url)),server:{host:'127.0.0.1',port:0}});
  await server?.listen();
  const origin=external || 'http://127.0.0.1:'+server.httpServer.address().port;
  const browser=await chromium.launch({channel:'msedge',headless:true});
  t.after(async()=>{await browser.close();await server?.close();});
  const page=await browser.newPage({viewport:{width,height:900}});
  page.setDefaultTimeout(7000);
  const user={id:'manager',displayName:'مدیر آزمایشی',roleTitle:'مدیر کارخانه',accessResolved:true,permissions:['dashboard','profile','chat','chat:direct'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1}))};
  const peer={id:'peer',displayName:'همکار آزمون',roleTitle:'همکار'};
  const room={id:'room',type:'direct',currentRole:'owner',unreadCount:0,updatedAt:'2026-11-22 08:00:00',members:[user,peer].map(v=>({userId:v.id,displayName:v.displayName}))};
  let rooms=[], holdNext=false, failure='',release,held;
  const awaitingHeld=new Promise(resolve=>{held=resolve;});
  await page.route('**/*', async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin)return route.abort();
    if(!url.pathname.startsWith('/api/')) return route.continue();
    if(['/api/auth/me','/api/profile'].includes(url.pathname))return route.fulfill({json:{user}});
    if(url.pathname==='/api/chat'){
      if(req.method()==='POST'){
        const body=req.postDataJSON();
        if(body.action==='mark-read')return route.fulfill({json:{ok:true}});
        assert.equal(body.action,'create-direct');assert.equal(body.otherUserId,peer.id);
        if(failure==='inactive')return route.fulfill({status:400,json:{error:'کاربر انتخاب‌شده فعال نیست.'}});
        if(failure==='forbidden')return route.fulfill({status:403,json:{error:'اجازه ثبت ندارید.'}});
        if(failure==='invalid')return route.fulfill({body:'invalid'});
        rooms=[room];return route.fulfill({json:{conversations:rooms,conversationId:room.id}});
      }
      if(url.searchParams.has('conversationId'))return route.fulfill({json:{messages:[],nextCursor:null}});
      const snapshot=rooms;
      if(holdNext){holdNext=false;held();await new Promise(resolve=>{release=resolve;});}
      return route.fulfill({json:{conversations:snapshot,users:[user,peer]}});
    }
    return route.fulfill({json:{groups:[],metrics:[],notifications:[],definitions:[],records:[],items:[],conversations:[],users:[],warehouses:[],preferences:{}}});
  });
  await page.goto(origin+'/tests/fixtures/planning-manual-refresh.html?view=chat');
  const open=page.getByRole('button',{name:'گفت‌وگوی جدید',exact:true});
  await open.click();
  const dialog=page.getByRole('dialog'),option=dialog.getByRole('option',{name:/همکار آزمون/});
  for(const kind of ['inactive','forbidden','invalid']){
    failure=kind;await option.click();
    await dialog.getByRole('alert').waitFor();
    assert.match(await dialog.getByRole('alert').innerText(),kind==='inactive'?/فعال نیست/:kind==='forbidden'?/اجازه/:/گفت‌وگو/);
  }
  failure='';holdNext=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await awaitingHeld;
  await option.click();const composer=page.getByLabel('متن پیام');await composer.waitFor();
  const done=page.waitForResponse(r=>r.url().endsWith('/api/chat') && r.request().method()==='GET');
  release();await done;await page.waitForTimeout(200);
  assert.ok(await composer.isVisible());
  if(width===390)await page.getByRole('button',{name:'بازگشت به فهرست گفت‌وگوها'}).click();
  await open.click();await option.click();await composer.waitFor();
});
