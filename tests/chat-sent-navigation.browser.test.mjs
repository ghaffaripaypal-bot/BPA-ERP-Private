import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
for(const width of [1440,390])test('direct message acknowledgement releases only the sent composer from real shell navigation '+width, {timeout:120000},async t=>{
 const external=process.env.BPA_BROWSER_ORIGIN;
 if(external&&new URL(external).hostname!=='127.0.0.1')throw Error('Local fixture only');
 const server=external?null:await createServer({configFile:fileURLToPath(new URL('./fixtures/chat-discussion-vite.config.mjs',import.meta.url)),server:{host:'127.0.0.1',port:0}});
 await server?.listen();const origin=external||'http://127.0.0.1:'+server.httpServer.address().port;
 const browser=await chromium.launch({channel:'msedge',headless:true});
 t.after(async()=>{await browser.close();await server?.close();});
 const page=await browser.newPage({viewport:{width,height:900}});
 page.setDefaultTimeout(10000);
 const user={id:'CHAT-SELF',displayName:'کاربر آزمون',roleTitle:'کاربر آزمون',accessResolved:true,permissions:['dashboard','profile','chat','chat:direct'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1}))};
 const names={A:'همکار الف',B:'همکار دوم'};
 const threads=Object.entries(names).map(([id,name])=>({id,type:'direct',title:'',description:'',currentRole:'member',unreadCount:0,updatedAt:'2026-11-22 08:00:00',members:[{userId:user.id,displayName:user.displayName},{userId:id,displayName:name}]}));
 const sentPayloads=[]; const messages={A:[],B:[]};let fail=false,hold=null,release;
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!==origin)return route.abort();if(!url.pathname.startsWith('/api/'))return route.continue();
  if(url.pathname==='/api/auth/me'||url.pathname==='/api/profile')return route.fulfill({json:{user}});
  if(url.pathname==='/api/files'&&req.method()==='POST')return route.fulfill({json:{attachment:{name:'attachment.txt',type:'text/plain',data:'r2:local-fixture'}}});
  if(url.pathname==='/api/tasks' && url.searchParams.get('scope')==='directory')return route.fulfill({json:{users:Object.entries(names).map(([id,name])=>({id,name,roleTitle:'همکار'})),positions:[]}});
  if(url.pathname==='/api/chat'){
   if(req.method()==='POST'){
    const p=req.postDataJSON();
    if(p.action==='mark-read')return route.fulfill({json:{ok:true}});
    assert.equal(p.action,'send');sentPayloads.push(p);if(hold)await hold;
    if(fail)return route.fulfill({status:503,json:{error:'ارسال آزمایشی ناموفق'}});
    messages[p.conversationId].push({id:'S'+messages[p.conversationId].length,conversationId:p.conversationId,senderUserId:user.id,senderName:user.displayName,body:p.body,attachmentData:p.attachment?.data||'',attachmentName:p.attachment?.name||'',createdAt:'2026-11-22 08:01:00'});
    return route.fulfill({json:{messages:messages[p.conversationId]}});
   }
   const id=url.searchParams.get('conversationId');return route.fulfill({json:id?{messages:messages[id]||[],nextCursor:null}:{conversations:threads,users:Object.entries(names).map(([id,displayName])=>({id,displayName,roleTitle:"همکار"}))}});
  }
  return route.fulfill({json:{groups:[],metrics:[],notifications:[],definitions:[],records:[],items:[],conversations:[],users:[],warehouses:[],preferences:{}}});
 });
 const form=page.locator('.chat-compose'),body=form.getByLabel('متن پیام'),send=form.locator('.chat-send-button'),nav=page.locator('.user-card-button');
 const stay=page.getByRole('button',{name:'ماندن در فرم',exact:true});
 const open=async()=>{await page.goto(origin+'/tests/fixtures/planning-manual-refresh.html?view=chat');await page.locator('.chat-conversations>button').filter({hasText:names.A}).click();await body.waitFor();};
 const left=()=>page.waitForURL(url=>url.searchParams.get('view')==='profile',{timeout:4000});
 const assertSaved=async(text)=>{await page.locator('.chat-bubble').getByText(text,{exact:true}).waitFor();};
 await open();
 await body.fill('@');await page.getByRole('option',{name:/همکار الف/}).click();
 await page.reload();
 await page.locator('.chat-conversations>button').filter({hasText:names.A}).click();
 await page.waitForFunction(()=>document.querySelector('.chat-compose textarea')?.value.includes('@همکار الف'));
 await send.click();await assertSaved('@همکار الف');
 assert.deepEqual(sentPayloads.at(-1)?.mentions,[{kind:'user',id:'A'}],'restoring the draft must retain its explicitly selected recipient');
 await open();assert.equal(await send.isDisabled(),true);await body.fill('موقت');await body.fill('');await nav.click();await left();
 await open();await form.locator('input[type=file]').setInputFiles({name:'attachment.txt',mimeType:'text/plain',buffer:Buffer.from('local test')});
 await form.getByRole('button',{name:'حذف پیوست پیش از ارسال'}).waitFor();await nav.click();await stay.click();
 await send.click();await page.locator('.chat-bubble a[download="attachment.txt"]').waitFor();await nav.click();await left();
 await open();fail=true;await body.fill('پیام یک');await send.click();
 await page.getByText('ارسال آزمایشی ناموفق',{exact:true}).waitFor();await nav.click();await stay.click();
 assert.equal(await body.inputValue(),'پیام یک');fail=false;await send.click();await assertSaved('پیام یک');
 assert.equal(await body.inputValue(),'');await nav.click();
 assert.equal(await stay.count(),0,'acknowledged message opened the unsaved-changes dialog');await left();
 await open();await body.fill('پیام دوم');
 hold=new Promise(resolve=>{release=resolve;});await send.click();await body.fill('پیش‌نویس بعدی');release();hold=null;
 await assertSaved('پیام دوم');assert.equal(await body.inputValue(),'پیش‌نویس بعدی');await nav.click();await stay.click();
 // A second form inside the real shell is guarded by the same document listener.
 await page.evaluate(()=>{const other=document.createElement('form'),note=document.createElement('textarea');note.name='other-note';note.setAttribute('aria-label','فرم مستقل');other.append(note);document.querySelector('.content').append(other);});
 await page.getByLabel('فرم مستقل').fill('محفوظ');await send.click();await assertSaved('پیش‌نویس بعدی');
 await nav.click();await stay.click();assert.equal(await page.getByLabel('فرم مستقل').inputValue(),'محفوظ');
 assert.equal(await form.getAttribute('data-bpa-unsaved'),'false');
 await nav.click();await page.getByRole('button',{name:'خروج بدون ذخیره',exact:true}).click();await left();
 await open();await body.fill('ارسال از اتاق اول');
 hold=new Promise(resolve=>{release=resolve;});await send.click();
 const room=async id=>{const button=page.locator('.chat-conversations>button').filter({hasText:names[id]});
  if(!await button.isVisible())await page.getByRole('button',{name:'بازگشت به فهرست گفت‌وگوها'}).click();
  await button.click();
 };
 await room('B');await body.fill('پیام مستقل اتاق دوم');
 release();hold=null;
 await page.waitForFunction(()=>!document.querySelector('.chat-send-button').disabled);
 assert.equal(await body.inputValue(),'پیام مستقل اتاق دوم');
 await nav.click();await stay.click();
 await room('A');await assertSaved('ارسال از اتاق اول');assert.equal(await body.inputValue(),'');
 await room('B');assert.equal(await body.inputValue(),'پیام مستقل اتاق دوم');
 await nav.click();await stay.click();
});