import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const packet=JSON.parse(await readFile(new URL('../docs/data/bom-pdf-20261031/definitions.json',import.meta.url),'utf8'));
for(const width of [1440,390])test(`PDF count-only recipes, independent choices and exact explanations render with old choices hidden at ${width}`,{timeout:180000},async t=>{
 const definitions=packet.definitions.filter(d=>d.productCode==='BPD-10');
 const catalog=new Map(definitions.flatMap(d=>d.rows).filter(r=>r.catalogCode).map(r=>[r.catalogCode,{id:'C-'+r.catalogCode,code:r.catalogCode,name:r.catalogName,baseUnit:r.catalogBaseUnit}]));
 const data={currentUser:{id:'local-manager',displayName:'مدیر آزمون',permissions:[{viewId:'bom',canView:1,canRecord:1,canEdit:1}]},products:[{id:'P',code:'BPD-10',name:'تروکار 10 دوقلو',isActive:1}],revisions:definitions.map(d=>({id:d.id,productId:'P',revisionNo:d.sourcePage,status:d.sourcePage===1?'active':'available',canEdit:true,canEditMetadata:true,bomName:d.bomName,sourceName:d.sourceFile,notes:d.description})),lines:definitions.flatMap(d=>d.rows.map((r,i)=>({id:d.id+'-'+i,bomRevisionId:d.id,section:r.section,itemName:r.catalogName||r.name,itemCode:r.catalogCode,catalogItemId:r.catalogCode?'C-'+r.catalogCode:'',quantity:r.quantity,unit:r.unit}))),catalogItems:[...catalog.values()]};
 data.revisions.push({id:'OLD',productId:'P',revisionNo:99,status:'archived',canEdit:false,bomName:'قدیمی حذف‌شده از انتخاب',notes:'سابقه'});
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],writes=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{try{localStorage.clear();sessionStorage.clear();}catch{/* storage may be blocked */}});await page.addInitScript(data=>window.__bomQuantityData=data,data);
 await page.route('**/api/master-definitions**',r=>r.fulfill({json:{definitions:[]}}));
 await page.route('**/api/catalog',r=>{if(r.request().method()==='POST')writes.push(r.request().postDataJSON());return r.fulfill({json:data})});
 await page.goto(server.url+'/tests/fixtures/bom-quantity-editor.html',{waitUntil:'networkidle'});
 {const node=page.locator('.bom-tree .tree-node').filter({hasText:'تروکار 10 دوقلو'});if(await node.isVisible())await node.click({force:true});else{await page.locator('.bom-product-picker-toggle').click();await page.getByRole('option').filter({hasText:'تروکار 10 دوقلو'}).click();}}
 const picker=page.getByRole('combobox',{name:'انتخاب BOM',exact:true});
 assert.deepEqual(await picker.locator('option').evaluateAll(options=>options.map(o=>o.value)),definitions.map(d=>d.id));
 for(const d of definitions){
  await picker.selectOption(d.id);
  assert.equal(await page.locator('details.bom-notes p').textContent(),d.description);
 }
 await picker.selectOption(definitions[0].id);
 const source=definitions[0].rows.find(r=>r.name==='قفل کانولا');
 const row=page.getByRole('row').filter({has:page.getByText(source.catalogName,{exact:true})});
 await row.getByRole('button',{name:/^ویرایش /}).click();
 const dialog=page.getByRole('dialog');assert.equal(await dialog.locator('[name=quantity]').inputValue(),'4');
 assert.equal(source.unit,'عدد');
 assert.ok((await row.textContent()).includes('عدد'));
 await mkdir('output/bom-pdf-20261031',{recursive:true});await page.screenshot({path:`output/bom-pdf-20261031/bom-count-${width}.png`,fullPage:true});
 assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
});
