import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright').catch(() =>
  import(pathToFileURL(process.env.USERPROFILE+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')));
const user={
  id:'usr-milad-zamani',displayName:'مدیر آزمایشی',roleTitle:'مدیر تولید',accessResolved:true,
  permissions:['dashboard','chat','plan','ppc','work-orders','production-dossier','warehouse','inventory-counts','daily-reports','performance','profile'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1})),
};
const peer={id:'SYN-PEER',displayName:'همکار آزمایشی',isActive:1};
const conversation={id:'SYN-CONV',type:'direct',title:'',description:'',currentRole:'member',unreadCount:0,
  members:[{userId:user.id,displayName:user.displayName},{userId:peer.id,displayName:peer.displayName}]};
const messages=[{id:'SYN-MESSAGE',conversationId:conversation.id,senderUserId:peer.id,senderName:peer.displayName,
  body:'پیام آزمایشی',attachmentData:'',createdAt:'2026-11-08T09:00:00Z'}];
let server,browser,base;

test.before(async()=>{
  server=await createServer({configFile:fileURLToPath(new URL('./fixtures/operation-vite.config.mjs',import.meta.url)),
    cacheDir:'output/chat-sidebar-layout/fixture-'+process.pid,css:{postcss:{plugins:[]}},
    server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});
  await server.listen();
  base='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({channel:'msedge',headless:true});
});
test.after(async()=>{await browser?.close();await server?.close();});

async function open(width,view) {
  const page=await browser.newPage({viewport:{width,height:900}}),posts=[],errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==base) return route.abort();
    if(!url.pathname.startsWith('/api/')) return route.continue();
    if(request.method()==='POST') {
      posts.push({path:url.pathname,action:request.postDataJSON()?.action});
      return route.fulfill({json:{ok:true}});
    }
    const responses={
      '/api/auth/me':{user},'/api/appearance':{preferences:{theme:'light',backgroundKey:''}},
      '/api/push':{enabled:false,subscriptions:[]},'/api/notifications':{notifications:[]},
      '/api/chat':url.searchParams.has('conversationId')?{messages,nextCursor:null}:{conversations:[conversation],users:[peer,user]},
      '/api/workbench':{userId:user.id,range:{mode:'today',today:'1405/08/17'},groups:[],metrics:[],totalTasks:0,generatedAt:'2026-11-08T09:00:00Z'},
      '/api/admin/users':{users:[peer,user]},
    };
    return route.fulfill({json:responses[url.pathname]||{}});
  });
  await page.goto(base+'/tests/fixtures/planning-manual-refresh.html?view='+view);
  await page.locator('.app-shell').waitFor();
  return {page,posts,errors};
}

for(const width of [1440,390]) test('saved chat draft keeps the editor and controls inside the room at '+width,{timeout:60000},async()=>{
  const {page,posts,errors}=await open(width,'chat');
  try {
    const select=()=>page.locator('.chat-conversations > button').first().click();
    const composer=page.locator('.chat-compose'),editor=composer.getByRole('textbox',{name:'متن پیام'});
    await select();
    await editor.fill('پاسخ آزمایشی که فقط در پیش‌نویس ذخیره می‌شود');
    await composer.getByRole('button',{name:'پاک کردن پیش‌نویس'}).waitFor();
    await page.reload();
    await select();
    const clear=composer.getByRole('button',{name:'پاک کردن پیش‌نویس'});
    await clear.waitFor();
    const layout=await composer.evaluate(form=>{
      const size=element=>{const {left,right,top,bottom,width}=element.getBoundingClientRect();return {left,right,top,bottom,width};};
      return {form:size(form),room:size(form.closest('.chat-room')),draft:size(form.querySelector('[data-draft-notice]')),
        editor:size(form.querySelector('textarea')),attach:size(form.querySelector('.chat-attachment-button')),
        send:size(form.querySelector('.chat-send-button')),clear:size(form.querySelector('[data-draft-notice] button')),viewport:innerWidth};
    });
    assert.ok(layout.draft.width>=layout.form.width-30,'Draft notice must span the composer: '+JSON.stringify(layout));
    assert.ok(layout.draft.bottom<=layout.editor.top && layout.editor.width>layout.form.width/2,JSON.stringify(layout));
    assert.ok(layout.clear.left>=layout.draft.left && layout.clear.right<=layout.draft.right,JSON.stringify(layout));
    assert.ok(Math.abs(layout.send.bottom-layout.editor.bottom)<=1 && Math.abs(layout.attach.bottom-layout.editor.bottom)<=1,JSON.stringify(layout));
    for (const child of [layout.editor,layout.attach,layout.send,layout.clear]) {
      assert.ok(child.left>=layout.room.left && child.right<=layout.room.right && child.right<=layout.viewport &&
        child.top>=layout.room.top && child.bottom<=layout.room.bottom,JSON.stringify(layout));
    }
    assert.equal(await editor.inputValue(),'پاسخ آزمایشی که فقط در پیش‌نویس ذخیره می‌شود');
    await clear.click();
    assert.equal(await editor.inputValue(),'');
    assert.ok(!posts.some(call=>call.path==='/api/chat' && call.action==='send'));
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});

test('desktop compact navigation keeps long titles and every shortcut within its rail',{timeout:60000},async()=>{
  const {page,errors}=await open(1440,'dashboard');
  try {
    await page.getByRole('button',{name:'بستن منوی سمت راست'}).click();
    const sidebar=page.locator('.sidebar.collapsed');
    await sidebar.locator('.compact-group-title').first().waitFor();
    const layout=await sidebar.evaluate(rail=>{
      const nav=rail.querySelector('nav'), bounds=nav.getBoundingClientRect();
      const railBounds=rail.getBoundingClientRect(),toggle=rail.querySelector('.sidebar-collapse-toggle').getBoundingClientRect();
      const labels=[...nav.querySelectorAll('.compact-group-title')].map(label=>({text:label.textContent,height:label.clientHeight,lineHeight:parseFloat(getComputedStyle(label).lineHeight),padding:parseFloat(getComputedStyle(label).paddingTop)+parseFloat(getComputedStyle(label).paddingBottom)}));
      const clipped=[...nav.querySelectorAll('a')].filter(link=>{const box=link.getBoundingClientRect();return box.left<bounds.left-1||box.right>bounds.right+1;}).map(link=>link.getAttribute('aria-label'));
      return {navWidth:nav.clientWidth,scrollWidth:nav.scrollWidth,labels,clipped,toggleInside:toggle.left>=railBounds.left&&toggle.right<=railBounds.right};
    });
    assert.ok(layout.labels.some(label=>label.text.length>12),JSON.stringify(layout));
    assert.ok(layout.labels.every(label=>label.height<=Math.ceil(label.lineHeight+label.padding)+1),JSON.stringify(layout));
    assert.equal(layout.scrollWidth,layout.navWidth,JSON.stringify(layout));
    assert.deepEqual(layout.clipped,[],JSON.stringify(layout));
    assert.equal(layout.toggleInside,true);
    await page.getByRole('button',{name:'باز کردن منوی سمت راست'}).click();
    assert.equal(await sidebar.count(),0);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});

test('mobile navigation still exposes full section names and closes from its backdrop',{timeout:60000},async()=>{
  const {page,errors}=await open(390,'dashboard');
  try {
    await page.locator('.menu-button').click();
    const sidebar=page.locator('.sidebar.open');
    await sidebar.locator('.nav-group-toggle').first().waitFor();
    assert.equal(await sidebar.locator('.compact-group-title').count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    await page.locator('.sidebar-backdrop').click({position:{x:2,y:30}});
    assert.equal(await sidebar.count(),0);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});
