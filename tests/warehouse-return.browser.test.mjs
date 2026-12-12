import '../scripts/browser-test-runtime.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createServer} from 'vite';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE);

// Reuse the route tests' in-memory SQLite adapter and session stub. The page makes
// HTTP requests to the actual route handlers, including the conflict refresh.
async function fixture(){
 const file=new URL('./cleanroom-warehouse-routing-api.test.mjs',import.meta.url);
 const src=readFileSync(file,'utf8');
 const support=src.split('\ntest(')[0]
  .replace('import.meta.url',JSON.stringify(file.href))
  .replace(/from (["'])(\.\.?\/[^"']+)\1/g,(_,q,p)=>'from '+JSON.stringify(new URL(p,file).href))
  .replace("from 'typescript'","from "+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 const code=support+src.slice(src.indexOf('async function pendingReturn()')).split('\ntest(')[0]+
  '\nexport {api,transfers,fixture,pendingReturn,db};export const login=user=>{actor=user;};';
 return import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
}

test('return and stale reservation go through real local routes at desktop and mobile widths',{timeout:150000},async t=>{
 const f=await fixture();t.after(()=>f.db?.close());
 const calls=[],errors=[];
 const server=await createServer({configFile:false,logLevel:'error',cacheDir:'output/warehouse-return/vite',
  optimizeDeps:{entries:['tests/fixtures/warehouse-return.html']},server:{host:'127.0.0.1',port:0,watch:null},
  plugins:[{name:'warehouse-test-api',configureServer(vite){
   vite.middlewares.use(async(req,res,next)=>{
    const url=new URL(req.url,'http://127.0.0.1');
    if(!url.pathname.startsWith('/api/'))return next();
    const handler={'/api/warehouses':f.api,'/api/warehouse-transfers':f.transfers}[url.pathname];
    if(!handler){res.setHeader('content-type','application/json');res.end(JSON.stringify({rows:[],catalog:[],links:[],products:[]}));return;}
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const r=await handler[req.method](new Request(url,{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined}));
    calls.push([req.method,req.url,r.status]);
    res.writeHead(r.status,Object.fromEntries(r.headers));res.end(await r.text());
   });
  }}]});
 await server.listen();t.after(()=>server.close());
 const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 const dir='output/warehouse-return';mkdirSync(dir,{recursive:true});
 for(const width of [1440,390]){
  const {sender,receiver,state}=await f.pendingReturn();
  const p=await browser.newPage({viewport:{width,height:960}});p.setDefaultTimeout(10000);
  p.on('pageerror',e=>errors.push(e.message));
  const open=async(user,extra='')=>{
   f.login(user);
   await p.goto(server.resolvedUrls.local[0]+'tests/fixtures/warehouse-return.html?actor='+user.id+extra,{waitUntil:'domcontentloaded'});
  };
  const button=name=>p.getByRole('button',{name,exact:true});
  const capture=async name=>{
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
   const path=dir+'/'+name+'-'+width+'.png';
   if(name==='pending'||name==='received'){
    const row=p.locator('.transfer-table tbody tr').first();
    await row.scrollIntoViewIfNeeded();
    await row.screenshot({path});
   }else await p.screenshot({path});
  };
  try{
   await open(receiver);
   await button('رد در مقصد').waitFor();
   if(width===390)assert.equal(await p.locator('.transfer-table .responsive-table').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
   await button('رد در مقصد').click();
   assert.ok(await button('ثبت رد و برگشت').isDisabled());
   await p.locator('textarea[name=reason]').fill('بسته آسیب دیده');
   await capture('reject');
   await button('ثبت رد و برگشت').click();
   await p.getByText('در حال برگشت به مبدأ',{exact:true}).waitFor();
   assert.equal(await button('تأیید دریافت').count(),0);
   assert.equal(await button('تأیید وصول برگشت').count(),0);
   assert.deepEqual(state(),['returning',55,0,1]);
   await open(sender);
   await button('تأیید وصول برگشت').waitFor();
   await capture('pending');
   await button('تأیید وصول برگشت').click();
   await button('کل کالا را تحویل گرفتم').click();
   await p.getByText('برگشت در مبدأ تحویل شد',{exact:true}).waitFor();
   assert.match(await p.locator('.transfer-table').innerText(),/بسته آسیب دیده/);
   assert.deepEqual(state(),['returned',75,0,2]);
   await capture('received');
   f.fixture();
   f.db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','C','قطعه','عدد');
    UPDATE inventory_items SET current_qty=50,catalog_item_id='C' WHERE id='stock'`);
   await open(sender,'&out=1');
   await p.locator('select[name=warehouseId]').selectOption('clean');
   await p.locator('select[name=itemId]').selectOption('stock');
   const q=p.locator('input[name=quantity]'),submit=q.locator('xpath=ancestor::form').locator('button[type=submit]');
   assert.equal(await q.getAttribute('max'),'50');await q.fill('40');
   f.db.exec(`INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,quantity,fulfilled_qty,source_type,source_id,source_line_id,status,created_by_user_id,created_by_name)
    VALUES('hold','clean','C','قطعه',20,0,'production_order','test','line','active','f','f');
    INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit) VALUES('hold','stock','test','raw','عدد')`);
   calls.length=0;await submit.click();
   await p.getByText(/موجودی انبار تازه شد/).waitFor();
   assert.deepEqual(calls,[['POST','/api/warehouses',409],['GET','/api/warehouses?section=out',200]]);
   assert.equal(await q.getAttribute('max'),'30');assert.equal(await q.inputValue(),'40');
   assert.ok(await submit.isDisabled());
   assert.equal(f.db.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);
   assert.match(await p.locator('#movement-quantity-help').innerText(),/حداکثر قابل خروج: ۳۰ عدد/);
   await q.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   await capture('cap');
   assert.deepEqual(errors,[]);
  }catch(e){console.error(errors,calls.slice(-6),(await p.locator('body').innerText()).slice(-800));throw e;}
  finally{await p.close();}
 }
});
