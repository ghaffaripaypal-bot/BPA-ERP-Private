import * as alertRead from '../app/lib/system-alerts-read.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import{mkdir,copyFile,readFile,writeFile}from'node:fs/promises';import{DatabaseSync}from'node:sqlite';import{createHash}from'node:crypto';import{startPushFixtureServer}from'./fixtures/push-vite-server.mjs';
import{readyPackingData,recordReadyPacking}from'../app/lib/ready-product-packaging.mjs';
import ts from'typescript';import vm from'node:vm';import * as bomPolicy from'../app/lib/bom-revision-policy.mjs';import * as readiness from'../app/lib/definition-readiness.mjs';import * as bomAmount from'../app/lib/bom-amount.mjs';
import {readFileSync,readdirSync} from 'node:fs';
import * as bomAmendments from '../app/lib/bom-amendments.mjs';
import * as bomAuthenticity from '../app/lib/bom-authenticity-policy.mjs';
import * as injectionMoldCatalog from '../app/lib/injection-mold-catalog.mjs';
import * as injectionWorkbookReference from '../app/lib/injection-mold-workbook-reference.mjs';
import * as el009Provenance from '../app/lib/el009-provenance.mjs';
import * as inventoryCatalogConsolidation from '../app/lib/inventory-catalog-consolidation.mjs';
import {seedSyntheticProductionDb} from './fixtures/synthetic-production-db.mjs';
const{chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const explicitBackup=process.env.BPA_READY_COPY_SOURCE;
const backup=explicitBackup??'output/liara-migration/release-0.22.68-offinstance-1792964455781/restored/erp.sqlite';
const sourceHash='9403889b9c41bb0af4400544bb63118682d34d938a07f3a32bc15a0497669f98';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const user={id:'usr-danesh',displayName:'دانش'};
const fixtureOptions={dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']};
function adapter(sql){return{prepare(q){let args=[];return{sql:q,bind(...v){args=v;return this;},async first(){return sql.prepare(q).get(...args)||null;},async all(){return{results:sql.prepare(q).all(...args)};},async run(){return{meta:{changes:sql.prepare(q).run(...args).changes}};},args:()=>args};},async batch(ss){sql.exec('BEGIN');try{const result=ss.map(s=>{const stmt=sql.prepare(s.sql);return stmt.columns().length?{results:stmt.all(...s.args())}:{meta:{changes:stmt.run(...s.args()).changes}};});sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};}
test('actual ready form selects BOM and corrects rejected quantity on isolated true-catalog copy at1440/390',{skip:"Needs private restored 0.22.68 ERP SQLite (BPA_READY_COPY_SOURCE); not available in CI.",timeout:180000},async t=>{
 const before=hash(await readFile(backup));assert.equal(before,sourceHash,'Requires the unchanged0.22.68 restored source');await mkdir('output/stage2-ready-bom',{recursive:true});
 const server=await startPushFixtureServer(fixtureOptions);t.after(()=>server.close());const browser=await chromium.launch({channel:'msedge',headless:true});t.after(()=>browser.close());const evidence=[];
 for(const width of [1440,390]){
  const file=`output/stage2-ready-bom/browser-copy-${width}.sqlite`;await copyFile(backup,file);const sql=new DatabaseSync(file);t.after(()=>sql.close());sql.exec(await readFile('deployment/node-host/release-migrations/0096_ready_product_bom_products.sql','utf8'));sql.exec(await readFile('deployment/node-host/release-migrations/0105_physical_packaging_stages.sql','utf8'));const db=adapter(sql),pack=sql.prepare("SELECT id FROM warehouses WHERE code='WH-PACK'").get().id;
  sql.prepare("UPDATE warehouses SET keeper_user_id='usr-danesh' WHERE id=?").run(pack);
  const materials=['EP002','EP049','EP042','EL009','EL012','EO863'];
  for(const code of ['PA-BF-18','ITM-E72434FC',...materials]){const c=sql.prepare('SELECT * FROM inventory_catalog WHERE code=?').get(code);sql.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES(?,?,?,?,?,?,?)').run('LOCAL-'+code,pack,c.id,c.name,c.base_unit,'ISOLATED-TEST-'+width,1000);}
  for(const [code,sourceCode]of [['PA-BF-18','PA-BF-18'],['PA-BF-23','ITM-E72434FC']]){const product=sql.prepare('SELECT id FROM products WHERE code=?').get(code);sql.prepare('INSERT INTO bom_revisions(id,product_id,revision_no,bom_name) VALUES(?,?,?,?)').run('LOCAL-'+code,product.id,900+width,'آزمون کپی '+code);for(const [material,quantity]of [[sourceCode,'1'],['EP002','0.30/200'],['EP049','1/10'],['EP042','1/100'],['EL009','2'],['EL012','1'],['EO863','1']]){const c=sql.prepare('SELECT * FROM inventory_catalog WHERE code=?').get(material);sql.prepare('INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit) VALUES(?,?,?,?,?,?,?,?)').run('LOCAL-'+code+'-'+material,'LOCAL-'+code,'بسته‌بندی',c.name,c.code,c.id,quantity,c.base_unit);}sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES(?,?,'بسته‌بندی','برچسب اصالت','2','عدد')").run('AUTH-'+code,'LOCAL-'+code);}
  const page=await browser.newPage({viewport:{width,height:950}}),errors=[],writes=[];page.on('pageerror',e=>errors.push(e.message));let reject=true;
  await page.route('**/api/ready-product-packaging',async route=>{const req=route.request();if(req.method()==='GET'){const data=await readyPackingData(db,user,{canRecord:!page.url().includes('?reader')});return route.fulfill({json:data});}const payload=req.postDataJSON();writes.push(payload);if(reject)sql.prepare("UPDATE bom_revisions SET status='archived' WHERE id=?").run(payload.bomRevisionId);const response=await recordReadyPacking(db,user,payload,new Request(req.url(),{method:'POST',headers:req.headers()}));if(reject){sql.prepare("UPDATE bom_revisions SET status='active' WHERE id=?").run(payload.bomRevisionId);reject=false;}await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});});
  await page.route('**/api/operation-requests**',r=>r.fulfill({json:{operation:{status:'unknown'}}}));await page.goto(server.url+'/tests/fixtures/ready-product-packing.html',{waitUntil:'networkidle'});
  assert.equal(await page.getByLabel('BOM بسته‌بندی',{exact:true}).count(),1);
  await page.getByLabel('محصول آماده',{exact:true}).selectOption('HPB-L');await page.getByText('BOM فعال و کامل بسته‌بندی را در محصولات و BOM تعریف کنید.',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'ثبت بسته‌بندی محصول آماده',exact:true}).isEnabled(),false);assert.equal(await page.getByRole('link',{name:'تکمیل محصولات و BOM'}).getAttribute('href'),'/?view=bom');
  await page.getByLabel('محصول آماده',{exact:true}).selectOption('PA-BF-23');await page.getByLabel('BOM بسته‌بندی',{exact:true}).selectOption('LOCAL-PA-BF-23');await page.getByLabel('تعداد محصول برای بسته‌بندی').fill('۲');
  await page.getByLabel('محصول آماده',{exact:true}).selectOption('PA-BF-18');assert.equal(await page.getByLabel('BOM بسته‌بندی',{exact:true}).inputValue(),'');assert.equal(await page.getByLabel('تعداد محصول برای بسته‌بندی').inputValue(),'');await page.getByLabel('BOM بسته‌بندی',{exact:true}).selectOption('LOCAL-PA-BF-18');await page.getByLabel('تعداد محصول برای بسته‌بندی').fill('۱۰۱');await page.getByLabel('محصول و لات ورودی').selectOption('LOCAL-PA-BF-18');await page.getByLabel('تاریخ بسته‌بندی').fill('1405/08/04');assert.equal(await page.getByLabel('لات نهایی').evaluate(e=>e.readOnly),true);assert.equal(await page.getByLabel('لات نهایی').inputValue(),'ISOLATED-TEST-'+width);
  for(const code of materials.filter(c=>c!=='EP042'))await page.locator('[data-ready-material="'+code+'"] select').selectOption('LOCAL-'+code);
  assert.match(await page.locator('[data-ready-material="EL009"]').innerText(),/۲۰۲/);assert.match(await page.locator('[data-ready-material="EP002"]').innerText(),/۰٫۱۵۱۵/);assert.equal(await page.locator('[data-ready-material] input').count(),0);await page.screenshot({path:`output/stage2-ready-bom/preview-${width}.png`,fullPage:true});
  await page.getByRole('button',{name:'ثبت بسته‌بندی محصول آماده',exact:true}).click();await page.getByRole('alert').filter({hasText:'نسخهٔ فعال'}).waitFor();assert.equal(await page.getByLabel('لات نهایی').inputValue(),'ISOLATED-TEST-'+width);await page.getByLabel('تعداد محصول برای بسته‌بندی').fill('۱۰۰');await page.getByRole('button',{name:'ثبت بسته‌بندی محصول آماده',exact:true}).click();await page.getByText('بسته‌بندی محصول آماده ثبت شد؛ تحویل به انبار نهایی از مسیر ثبت‌شده ادامه می‌یابد.',{exact:true}).waitFor();
  assert.equal(writes[1].packedQty,100);assert.equal(writes[1].bomRevisionId,'LOCAL-PA-BF-18');assert.equal('authenticityLabelCount'in writes[1],false);assert.equal(sql.prepare('SELECT count(*) n FROM packaging_batches WHERE final_lot=? AND source_lot=?').get('ISOLATED-TEST-'+width,'ISOLATED-TEST-'+width).n,1);assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await page.screenshot({path:`output/stage2-ready-bom/saved-${width}.png`,fullPage:true});evidence.push({width,writes:writes.length,errors,sourceQty:sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='LOCAL-PA-BF-18'").get().n});await page.goto(server.url+'/tests/fixtures/ready-product-packing.html?reader',{waitUntil:'networkidle'});assert.equal(await page.getByRole('button',{name:'ثبت بسته‌بندی محصول آماده',exact:true}).isEnabled(),false);await page.close();
 }
 assert.equal(hash(await readFile(backup)),before);await writeFile('output/stage2-ready-bom/browser-evidence.json',JSON.stringify({sourceUnchanged:true,sourceSha256:before,evidence},null,2));
});

async function exerciseBomEditor(t,outputDirectory,openDatabase) {
  await mkdir(outputDirectory,{recursive:true});
  const compiledCatalog=ts.transpileModule(await readFile('app/api/catalog/route.ts','utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText;
  const server=await startPushFixtureServer(fixtureOptions);
  t.after(()=>server.close());
  const channel=process.env.BPA_BROWSER_CHANNEL??(process.platform==='win32'?'msedge':undefined);
  const browser=await chromium.launch({channel,headless:true});
  t.after(()=>browser.close());

  for (const width of [1440,390]) {
    const sql=await openDatabase(width);
    t.after(()=>sql.close());
    const mod={exports:{}};
    const imports={
      '../../lib/bom-amendments.mjs':bomAmendments,
      '../../lib/bom-authenticity-policy.mjs':bomAuthenticity,
      '../../lib/system-alerts-read.mjs':alertRead,
      '../../lib/injection-mold-catalog.mjs':injectionMoldCatalog,
      '../../lib/injection-mold-workbook-reference.mjs':injectionWorkbookReference,
      '../../lib/bom-revision-policy.mjs':bomPolicy,
      '../../lib/definition-readiness.mjs':readiness,
      '../../lib/bom-amount.mjs':bomAmount,
      '../../lib/el009-provenance.mjs':el009Provenance,
      '../../lib/inventory-catalog-consolidation.mjs':inventoryCatalogConsolidation,
      '../../../db/runtime-schema':{getRuntimeD1:()=>adapter(sql)},
      '../../../db/auth':{
        requireSessionUser:async()=>({id:'usr-milad-zamani',displayName:'مدیر'}),
        requireRolePermission:async()=>{},
      },
      '../../../db/audit':{writeAudit:async()=>{}},
    };
    vm.runInNewContext(compiledCatalog,{
      module:mod,exports:mod.exports,
      require(id) {
        if (!Object.hasOwn(imports,id)) throw Error('Unexpected import '+id);
        return imports[id];
      },
      Request,Response,Date,Intl,crypto,console,Error,URL,
    });

    const page=await browser.newPage({viewport:{width,height:950}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/api/catalog',async route=>{
      const req=route.request(),method=req.method();
      const request=new Request(req.url(),{method,body:method==='POST'?req.postData():undefined});
      const response=await mod.exports[method](request);
      await route.fulfill({status:response.status,body:await response.text(),headers:{'Content-Type':'application/json'}});
    });
    await page.route('**/api/master-definitions**',route=>route.fulfill({json:{definitions:[]}}));
    const isCatalogResponse=method=>response=>
      new URL(response.url()).pathname==='/api/catalog' && response.request().method()===method;
    const [loaded]=await Promise.all([
      page.waitForResponse(isCatalogResponse('GET')),
      page.goto(server.url+'/tests/fixtures/ready-product-bom-editor.html',{waitUntil:'networkidle'}),
    ]);
    assert.equal(loaded.status(),200,loaded.ok()?undefined:await loaded.text());

    const productCodes=['HPB-L','PA-BF-18','PA-BF-23'];
    const catalog=await loaded.json();
    for (const code of productCodes) {
      assert.equal(catalog.products.filter(product=>product.code===code && product.isActive).length,1);
      if (width===390) {
        await page.locator('.bom-product-picker-toggle').click();
        await page.getByRole('option').filter({hasText:code}).click();
      } else {
        await page.locator('.bom-tree button').filter({hasText:code}).click();
      }
      const newBom=page.getByRole('button',{name:'＋ BOM جدید',exact:true});
      assert.equal(await newBom.isEnabled(),true);
      await newBom.click();
      const bomName='نسخهٔ خالی کپی '+code;
      await page.getByLabel('نام BOM',{exact:true}).fill(bomName);
      const [created]=await Promise.all([
        page.waitForResponse(isCatalogResponse('POST')),
        page.getByRole('button',{name:'ایجاد BOM',exact:true}).click(),
      ]);
      assert.equal(created.status(),201,created.ok()?undefined:await created.text());
      await page.getByText('«'+bomName+'» ساخته شد و نسخه فعال محصول است.',{exact:true}).waitFor();
      const row=sql.prepare('SELECT r.id,r.status FROM bom_revisions r JOIN products p ON p.id=r.product_id WHERE p.code=? AND r.bom_name=?').get(code,bomName);
      assert.ok(row);
      assert.equal(row.status,'active');
      assert.equal(sql.prepare('SELECT count(*) n FROM bom_lines WHERE bom_revision_id=?').get(row.id).n,0);
    }
    assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    await page.screenshot({path:outputDirectory+'/editor-'+width+'.png',fullPage:true});
    await page.close();
  }
}

test('current normal BOM editor creates blank active revisions for all three approved product codes at 1440/390',{timeout:180000},async t=>{
  await exerciseBomEditor(t,'output/stage2-ready-bom/synthetic',()=>{
    const sql=new DatabaseSync(':memory:');
    try {
      seedSyntheticProductionDb(sql,{readFileSync,readdirSync,root:new URL('../',import.meta.url)});
      return sql;
    } catch (error) {
      sql.close();
      throw error;
    }
  });
});

test('historical normal BOM editor replay uses only the exact 0.22.68 archive',{timeout:180000},async t=>{
  let before;
  try {
    before=hash(await readFile(backup));
  } catch (error) {
    if (explicitBackup!==undefined || error.code!=='ENOENT') throw error;
    t.skip('Optional exact 0.22.68 archive not present; set BPA_READY_COPY_SOURCE for historical replay.');
    return;
  }
  assert.equal(before,sourceHash,'Requires the unchanged 0.22.68 restored source');
  const outputDirectory='output/stage2-ready-bom';
  try {
    await exerciseBomEditor(t,outputDirectory,async width=>{
      const copy=outputDirectory+'/editor-copy-'+width+'.sqlite';
      await copyFile(backup,copy);
      const sql=new DatabaseSync(copy);
      try {
        // Replay the historical records through the current Catalog route with its additive migrations.
        for (const migration of [
          '0096_ready_product_bom_products.sql',
          '0104_bom_display_labels.sql',
          '0133_el009_policy.sql',
          '0156_bom_revision_amendments.sql',
        ]) {
          sql.exec(await readFile('deployment/node-host/release-migrations/'+migration,'utf8'));
        }
        return sql;
      } catch (error) {
        sql.close();
        throw error;
      }
    });
  } finally {
    assert.equal(hash(await readFile(backup)),before,'Historical source must remain immutable');
  }
});
