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
const secondProduct={...product,id:'12D',code:'BPD-12',name:'تروکار دوقلو ۱۲'};
const root=new URL('../',import.meta.url);
const definitions={revisionId:'current-module',schemaReady:true,permissions:{canManage:true,canCreate:false},aliases:{},catalog:[{id:'center',code:'TEST-PART',name:'مغزی شیر',unit:'عدد'}],
 modules:[rules(pre,[input(joined,{moduleId:joined}),input(center,{catalogItemId:'center'})]),rules(joined,[input(canula),input(valve)])]};

test('products and BOM opens the selection-only tree and saves a reviewed recipe', {timeout:160000},async t=>{
 const playwright=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(process.env.USERPROFILE+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href);
 const fixturePath='tests/fixtures/planning-manual-refresh.html';
 const server=await createServer({root:fileURLToPath(root),configFile:false,logLevel:'error',cacheDir:join(tmpdir(),'bpa-product-tree-'+process.pid),optimizeDeps:{entries:[fixturePath],include:['react','react-dom/client','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});
 await server.listen();const browser=await playwright.chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
 t.after(async()=>{await browser.close();await server.close()});
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 for(const width of[1280,390])await t.test('approved current defaults and operational workflow at '+width,async()=>{
  const page=await browser.newPage({viewport:{width,height:900}}),post=[],modulePosts=[];
  page.setDefaultTimeout(10000);
  let grants=['bom','master-definitions'],productList=[product,secondProduct],currentDefinitions=definitions,emptyDefinition=false,catalogReads=0,treeReads=0;
  let recipe={flowVersionId:'installed',revisionId:'',schemaReady:true,canEdit:true,editableStageKeys:[pre,joined],overrides:{},
   lockedStageReasons:{[pack]:'این مسیر بسته‌بندی منبع مصوب مستقل دارد.'}};
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/'&&route.request().isNavigationRequest())return route.fulfill({response:await route.fetch({url:origin+'/'+fixturePath+url.search})});
   if(!url.pathname.startsWith('/api/'))return route.continue();
   if(['/api/auth/me','/api/profile'].includes(url.pathname))return route.fulfill({json:{user:{id:'usr-milad-zamani',displayName:'مالک آزمون',roleTitle:'نقش آزمون',accessResolved:true,
    permissions:['dashboard','profile',...grants].map(viewId=>({viewId,canView:1,canEdit:1}))}}});
   if(url.pathname==='/api/catalog'){
    catalogReads++;
    return route.fulfill({json:{products:[product,secondProduct].map(row=>({...row,isActive:1})),revisions:[],lines:[]}});
   }
   return route.fulfill({json:{definitions:[],groups:[],items:[],warehouses:[],records:[],notifications:[],metrics:[],preferences:{}}});
  });
  await page.route('**/api/module-definitions',async route=>{
   if(route.request().method()==='POST'){
    const request=route.request().postDataJSON();modulePosts.push(request);
    currentDefinitions={...definitions,modules:request.modules,revisionId:'current-module-2'};
   }
   return route.fulfill({json:currentDefinitions});
  });
  await page.route('**/api/product-definition-tree*',async route=>{
   treeReads++;
   const productId=new URL(route.request().url()).searchParams.get('productId');
   if(!productId)return route.fulfill({json:{products:productList}});
   return route.fulfill({json:{product:productId===secondProduct.id?secondProduct:product,moduleRevisionId:currentDefinitions.revisionId,
    editableModuleIds:emptyDefinition?[]:[pre,joined],operational:emptyDefinition?{revisionId:null,roots:[],stages:[]}:{revisionId:'installed',roots:[pack],stages},
    bom:grants.includes('bom')?{state:'active',revision:{id:'BOM-1',name:'فرمول فعلی',revisionNo:7},lines:[]}:{state:'restricted',revision:null,lines:[]}}});
  });
  await page.route('**/api/assembly-operational-recipes*',async route=>{
   if(route.request().method()==='POST'){
    const request=route.request().postDataJSON();post.push(request);
    recipe={...recipe,revisionId:'revision-new',overrides:Object.fromEntries(request.changes.map(row=>[row.parentKey,row.inputs]))};
   }
   return route.fulfill({json:recipe});
  });
  await page.goto(origin+'/?view=bom');
  const treeTab=page.getByRole('tab',{name:'درخت محصول',exact:true});
  await page.getByRole('tab',{name:'نسخه‌های BOM'}).waitFor({timeout:8000});
  assert.equal(await treeTab.getAttribute('aria-selected'),'false');
  await treeTab.click();
  assert.equal(new URL(page.url()).searchParams.get('tab'),'tree');
  await page.getByText(name(pack),{exact:true}).waitFor();
  assert.equal(await page.getByLabel('محصول فعال').inputValue(),product.id);
  assert.equal(await page.getByLabel('نوع تعریف').inputValue(),'operational');
  await page.getByLabel('محصول فعال').selectOption(secondProduct.id);
  assert.equal(new URL(page.url()).searchParams.get('productId'),secondProduct.id);
  await page.reload();
  await page.getByText(name(pack),{exact:true}).waitFor();
  assert.equal(await page.getByLabel('محصول فعال').inputValue(),secondProduct.id);
  await page.getByRole('tab',{name:'نسخه‌های BOM'}).click();
  await page.getByRole('heading',{name:'BOM '+secondProduct.name,exact:true}).waitFor();
  if(width===1280){
   const productCode=page.getByPlaceholder('کد رسمی محصول');
   await productCode.fill('TEST-FORM');
   const guard=page.getByRole('dialog',{name:'تغییرات ثبت نشده دارید'});
   await page.getByRole('tab',{name:'نسخه‌های BOM'}).click();
   assert.equal(await guard.count(),0);
   await treeTab.click();
   await guard.getByRole('button',{name:'ماندن در فرم'}).click();
   assert.equal(await productCode.inputValue(),'TEST-FORM');
   await page.goBack();
   await guard.getByRole('button',{name:'خروج بدون ذخیره'}).click();
  }else await page.goBack();
  await page.getByText(name(pack),{exact:true}).waitFor();
  assert.equal(await page.getByLabel('محصول فعال').inputValue(),secondProduct.id);
  await page.getByLabel('محصول فعال').selectOption(product.id);
  await page.getByText(name(pack),{exact:true}).waitFor();
  await page.getByText('محدودهٔ تغییر این مرحله',{exact:true}).click();
  await page.getByText('این مسیر بسته‌بندی منبع مصوب مستقل دارد.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'ویرایش ورودی‌های عملیاتی این مرحله'}).first().click();
  const editor=page.getByRole('form',{name:'ویرایش ورودی‌های مسیر عملیاتی'});
  await editor.getByText('اگر مرحله بین چند محصول',{exact:false}).waitFor();
  const handle=editor.getByRole('button',{name:'انتخاب مقصد برای '+name(center)});
  assert.equal(await page.locator('[draggable="true"]').count(),0,'no drag affordance in the work area');
  await handle.focus();await page.keyboard.press('Enter');
  await editor.getByLabel('مرحلهٔ مقصد در مسیر عملیاتی').selectOption(joined);
  await editor.getByRole('button',{name:'انتقال ورودی در پیش‌نویس'}).click();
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
  await page.getByLabel('نوع تعریف').selectOption('editable');
  await page.getByRole('button',{name:'مدیریت تعریف ماژول‌ها'}).click();
  const selector=page.getByLabel('ماژول',{exact:true});
  await selector.selectOption(joined);
  await page.getByLabel('نام نمایشی ماژول',{exact:true}).waitFor();
  assert.equal(await selector.inputValue(),joined);
  assert.equal(await page.locator('[data-product-definition-tree] [draggable="true"]').count(),0);
  const panelBox=await selector.boundingBox();
  const treeBox=await page.getByRole('region',{name:'درخت محصول',exact:true}).boundingBox();
  if(width===1280)assert.ok(panelBox.x<treeBox.x,'RTL selection editor stays to the left of the tree');
  else assert.ok(panelBox.y>treeBox.y,'the editor stacks below the tree on mobile');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  const versioned=page.locator('.product-tree-editor-panel');
  await versioned.getByRole('group',{name:'جزء 1',exact:true}).getByRole('combobox').first().selectOption('catalog:center');
  await versioned.getByLabel('مقدار جزء 1',{exact:true}).fill('۳');
  await versioned.getByLabel('دلیل تغییر',{exact:true}).fill('اصلاح تعریف مستقل آزمون');
  await versioned.getByRole('button',{name:'بازبینی تغییرات',exact:true}).click();
  assert.equal(modulePosts.length,0);
  await versioned.getByRole('button',{name:'ذخیره نسخه جدید',exact:true}).click();
  await page.getByText('نسخه جدید تعریف‌ها ذخیره شد.',{exact:true}).waitFor();
  assert.equal(modulePosts.length,1);
  assert.equal(modulePosts[0].baseRevisionId,definitions.revisionId);
  assert.deepEqual(modulePosts[0].modules.find(row=>row.id===joined).inputs[0],{name:name(center),catalogItemId:'center',unit:'عدد',quantity:3,source:'manual'});
  await page.getByLabel('نوع تعریف').selectOption('bom');
  const bomLink=page.getByRole('link',{name:'باز کردن همین محصول در محصولات و BOM'});
  assert.equal(await bomLink.getAttribute('href'),'/?view=bom&productId=10D');
  await bomLink.click();
  await page.getByRole('heading',{name:'BOM '+product.name,exact:true}).waitFor();
  grants=['master-definitions'];
  const readsBeforeTreeOnly=catalogReads;
  await page.goto(origin+'/?view=bom');
  await page.getByText(name(pack),{exact:true}).waitFor();
  assert.equal(await page.getByRole('tab',{name:'نسخه‌های BOM'}).count(),0);
  assert.equal(catalogReads,readsBeforeTreeOnly,'tree-only role does not fetch the normal BOM catalog');
  await page.getByLabel('نوع تعریف').selectOption('bom');
  await page.getByText('مجوز مشاهدهٔ BOM برای این حساب فعال نیست.',{exact:true}).waitFor();
  grants=['bom'];
  const treeReadsBeforeBomOnly=treeReads;
  const catalogReady=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/catalog');
  await page.goto(origin+'/?view=bom&tab=tree');
  await page.getByRole('tabpanel',{name:'نسخه‌های BOM'}).waitFor();
  await catalogReady;
  assert.equal(await treeTab.count(),0);
  assert.equal(treeReads,treeReadsBeforeBomOnly,'BOM-only role does not fetch the product tree');
  grants=[];
  const readsWithoutAccess={catalogReads,treeReads};
  await page.goto(origin+'/?view=bom&tab=tree');
  await page.getByText('این بخش برای نقش شما مجاز نیست؛ به نمای کلی هدایت شدید.').waitFor();
  assert.equal(await page.getByRole('tablist',{name:'محصولات و BOM'}).count(),0);
  assert.deepEqual({catalogReads,treeReads},readsWithoutAccess,'account without either permission reads neither source');
  grants=['bom','master-definitions'];emptyDefinition=true;
  await page.goto(origin+'/?view=bom&tab=tree&productId='+secondProduct.id);
  await page.getByLabel('نوع تعریف').selectOption('operational');
  await page.getByText('مسیر مونتاژ نصب‌شده‌ای برای این محصول پیدا نشد.',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('محصول فعال').inputValue(),secondProduct.id);
  productList=[];
  await page.goto(origin+'/?view=bom&tab=tree');
  await page.getByText('محصول فعالی وجود ندارد',{exact:true}).waitFor({state:'attached'});
  assert.equal(await page.getByText('مسیر مونتاژ نصب‌شده‌ای برای این محصول پیدا نشد.',{exact:true}).count(),0);
  await page.close();
 });
});
