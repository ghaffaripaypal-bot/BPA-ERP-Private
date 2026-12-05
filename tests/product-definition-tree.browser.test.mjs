import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'vite';

const pack='trocar:بسته بندی 10 دوقلو - ولو یک تکه',pre='trocar:پیش تولید کانولا سایز 10',joined='trocar:کانولا شیرخورده سایز 10';
const canula='trocar:کانولا سایز 10',valve='trocar:شیر',center='trocar:مغزی شیر';
const name=id=>id.slice(7);
const stageInput=(key,qty=1,child=false)=>({id:key,name:name(key),code:'',quantity:qty,unit:'عدد',childId:child?key:null,deferred:false,review:false});
const stage=(id,inputs,kind='module')=>({id,name:name(id),kind,inputs,issue:''});
const stages=[stage(pack,[stageInput(pre,2,true)],'ready'),stage(pre,[stageInput(joined,1,true),stageInput(center)]),stage(joined,[stageInput(canula),stageInput(valve)])];
const rules=(stageId,inputs)=>({id:stageId,name:name(stageId),family:'trocar',kind:'module',inputs,references:[],source:'fixture'});
const input=(id,metadata={})=>({name:name(id),quantity:1,unit:'عدد',source:'fixture',...metadata});
const product={id:'10D',code:'BPD-10',name:'تروکار دوقلو ۱۰',family:'تروکار',variant:'دوقلو'};
const root=new URL('../',import.meta.url);
const definitions={revisionId:'current-module',schemaReady:true,permissions:{canManage:true,canCreate:false},aliases:{},catalog:[{id:'center',code:'TEST-PART',name:'مغزی شیر',unit:'عدد'}],
 modules:[rules(pre,[input(joined,{moduleId:joined}),input(center,{catalogItemId:'center'})]),rules(joined,[input(canula),input(valve)])]};

test('current product tree loads its actual recipe, supports keyboard and drag moves, and reviews before publishing', {timeout:160000},async t=>{
 const playwright=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(process.env.USERPROFILE+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href);
 const fixturePath='tests/fixtures/assembly-module-settings.html';
 const server=await createServer({root:fileURLToPath(root),configFile:false,logLevel:'error',cacheDir:join(tmpdir(),'bpa-product-tree-'+process.pid),optimizeDeps:{entries:[fixturePath],include:['react','react-dom/client','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});
 await server.listen();const browser=await playwright.chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
 t.after(async()=>{await browser.close();await server.close()});
 for(const width of[1440,390])await t.test('approved current defaults and operational workflow at '+width,async()=>{
  const page=await browser.newPage({viewport:{width,height:900}}),post=[];
  let recipe={flowVersionId:'installed',revisionId:'',schemaReady:true,canEdit:true,editableStageKeys:[pre,joined],overrides:{},
   lockedStageReasons:{[pack]:'این مسیر بسته‌بندی منبع مصوب مستقل دارد.'}};
  await page.route('**/api/module-definitions',async route=>route.fulfill({json:definitions}));
  await page.route('**/api/product-definition-tree*',async route=>{
   if(!route.request().url().includes('productId='))return route.fulfill({json:{products:[product]}});
   return route.fulfill({json:{product,moduleRevisionId:'current-module',editableModuleIds:[pre,joined],operational:{revisionId:'installed',roots:[pack],stages},bom:{state:'active',revision:{id:'BOM-1',name:'فرمول فعلی',revisionNo:7},lines:[]}}});
  });
  await page.route('**/api/assembly-operational-recipes*',async route=>{
   if(route.request().method()==='POST'){
    const request=route.request().postDataJSON();post.push(request);
    recipe={...recipe,revisionId:'revision-new',overrides:Object.fromEntries(request.changes.map(row=>[row.parentKey,row.inputs]))};
   }
   return route.fulfill({json:recipe});
  });
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/'+fixturePath+'?tree=1');
  await page.getByText(name(pack),{exact:true}).waitFor();
  assert.equal(await page.getByLabel('محصول فعال').inputValue(),product.id);
  assert.equal(await page.getByLabel('نوع تعریف').inputValue(),'operational');
  await page.getByText('محدودهٔ تغییر این مرحله',{exact:true}).click();
  await page.getByText('این مسیر بسته‌بندی منبع مصوب مستقل دارد.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'ویرایش ورودی‌های عملیاتی این مرحله'}).first().click();
  const editor=page.getByRole('form',{name:'ویرایش ورودی‌های مسیر عملیاتی'});
  await editor.getByText('اگر مرحله بین چند محصول',{exact:false}).waitFor();
  const handle=editor.getByRole('button',{name:'جابه‌جایی عملیاتی '+name(center)});
  if(width===1440){
   await handle.dragTo(editor.locator('summary').filter({hasText:name(joined)}));
  }else{
   await handle.click();await editor.getByLabel('مرحلهٔ مقصد در مسیر عملیاتی').selectOption(joined);
   await editor.getByRole('button',{name:'انتقال ورودی در پیش‌نویس'}).click();
  }
  await editor.getByLabel('مقدار '+name(center)+' در '+name(joined)).fill('۲');
  await editor.getByLabel('دلیل اصلاح مسیر عملیاتی').fill('اصلاح تعریف مرحله آزمون');
  await editor.getByRole('button',{name:'بازبینی مسیر عملیاتی'}).click();
  assert.equal(post.length,0);
  const review=editor.getByRole('status').filter({hasText:'تغییرهای پیش‌نویس'});
  await review.getByText('مغزی شیر',{exact:true}).first().waitFor();
  assert.ok((await review.innerText()).includes('فعلی ۱ عدد'));
  assert.ok((await review.innerText()).includes('پیش‌نویس ۲ عدد'));
  await editor.getByRole('button',{name:'فعال‌سازی نسخهٔ عملیاتی'}).click();
  await editor.getByText('نسخهٔ جدید مسیر عملیاتی ذخیره شد.').waitFor();
  assert.equal(post.length,1);
  assert.deepEqual(post[0].changes.find(row=>row.parentKey===pre).inputs,[{componentKey:joined,quantity:1}]);
  assert.ok(post[0].changes.find(row=>row.parentKey===joined).inputs.some(row=>row.componentKey===center&&row.quantity===2));
  assert.equal(post[0].baseRevisionId,'');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await page.getByLabel('نوع تعریف').selectOption('bom');
  assert.equal(await page.getByRole('link',{name:'باز کردن همین محصول در محصولات و BOM'}).getAttribute('href'),'/?view=bom&productId=10D');
  await page.close();
 });
});
