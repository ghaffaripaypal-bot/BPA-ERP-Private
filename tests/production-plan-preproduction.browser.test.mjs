import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {shortageFixture} from './fixtures/production-plan-shortages-api.mjs';

const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');

function seedBpd5PreproductionScenario(f){
 f.sql.exec(`DELETE FROM production_orders;
  DELETE FROM production_plans;
  DELETE FROM inventory_items;
  UPDATE bom_revisions SET status='archived' WHERE status='active';
  INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
   VALUES('SCENARIO','مسئول برنامه‌ریزی','work-orders',1,1,0,0)
   ON CONFLICT(role_title,view_id) DO UPDATE SET can_record=1;
  INSERT INTO products(id,code,name,family) VALUES('BPD5','BPD-5','تروکار 5 دوقلو','تروکار');
  INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('BPD5-BOM1','BPD5',1,'available'),('BPD5-BOM2','BPD5',2,'active');
  INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('BPD5-TREE','BPD5-BROWSER-HASH','1405/07/29','آزمون مرورگر پیش‌تولید مونتاژ','test','آزمون');`);
 const cat=f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')");
 const ent=f.sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('BPD5-TREE',?,'trocar',?,?,?,?,?,?)");
 const edge=f.sql.prepare("INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('BPD5-TREE',?,?,?,?)");
 const bom=f.sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,unit,quantity) VALUES(?,?,?,?,?,'عدد',?)");

 for(const [id,code,name] of [
  ['ET004','ET004','شفت استیل سایز 5'],['ET052','ET052','شفت پلی کربنات 5'],['ET009','ET009','تیغ سایز 5'],
  ['ET026','ET026','شیر'],['ET027','ET027','مغزی'],['ET023','ET023','کانولا سایز 5'],
  ['ET028','ET028','در کانولا سایز 5'],['ET032','ET032','سیلیکون کوچک'],['ET033','ET033','سیلیکون بزرگ'],
  ['CAT-F6DA029B-2','ET058','تایوک چاپدار تروکار سایز 5'],
 ]){
  cat.run(id,code,name);
  if(id!=='CAT-F6DA029B-2')ent.run('trocar:'+name,name,'raw',id,code,'عدد','linked');
 }
 ent.run('trocar:تایوک 5','تایوک 5','raw','','','','unit_or_code_missing');
 for(const [name,kind] of [
  ['بسته بندی سایز 5 دوقلو','ready'],['بسته بندی سایز 5 دوقلو استیل','ready'],
  ['ماندرن پلی کربنات سایز 5','module'],['پیش تولید ماژول 1 سایز 5','module'],
  ['ماندرن استیل سایز 5','module'],['پیش تولید ماژول 1 استیل سایز 5','module'],
  ['پرس کانولا سایز 5','module'],['پیش تولید کانولا سایز 5','module'],['کانولا شیرخورده سایز 5','module'],
 ])ent.run('trocar:'+name,name,kind,'','','عدد','linked');

 const k=n=>'trocar:'+n;
 for(const [p,c,q,r] of [
  ['پیش تولید ماژول 1 سایز 5','شفت پلی کربنات 5',1,5],['پیش تولید ماژول 1 سایز 5','تیغ سایز 5',1,4],
  ['ماندرن پلی کربنات سایز 5','پیش تولید ماژول 1 سایز 5',1,14],
  ['پیش تولید ماژول 1 استیل سایز 5','شفت استیل سایز 5',1,11],['پیش تولید ماژول 1 استیل سایز 5','تیغ سایز 5',1,10],
  ['ماندرن استیل سایز 5','پیش تولید ماژول 1 استیل سایز 5',1,22],
  ['کانولا شیرخورده سایز 5','شیر',1,30],['کانولا شیرخورده سایز 5','کانولا سایز 5',1,31],
  ['پیش تولید کانولا سایز 5','کانولا شیرخورده سایز 5',1,32],['پیش تولید کانولا سایز 5','مغزی',1,33],
  ['پرس کانولا سایز 5','پیش تولید کانولا سایز 5',1,34],['پرس کانولا سایز 5','در کانولا سایز 5',1,35],
  ['پرس کانولا سایز 5','سیلیکون کوچک',1,36],['پرس کانولا سایز 5','سیلیکون بزرگ',1,37],
  ['بسته بندی سایز 5 دوقلو','ماندرن پلی کربنات سایز 5',1,56],['بسته بندی سایز 5 دوقلو','پرس کانولا سایز 5',2,57],
  ['بسته بندی سایز 5 دوقلو','تایوک 5',0.004,61],
  ['بسته بندی سایز 5 دوقلو استیل','ماندرن استیل سایز 5',1,65],['بسته بندی سایز 5 دوقلو استیل','پرس کانولا سایز 5',2,66],
  ['بسته بندی سایز 5 دوقلو استیل','تایوک 5',0.004,69],
 ])edge.run(k(p),k(c),q,r);

 for(const [id,code,name,qty] of [
  ['ET004','ET004','شفت استیل سایز 5','1'],['ET009','ET009','تیغ سایز 5','1'],
  ['ET026','ET026','شیر','2'],['ET027','ET027','مغزی','2'],
  ['ET023','ET023','کانولا سایز 5','2'],['ET028','ET028','در کانولا سایز 5','2'],
  ['ET032','ET032','سیلیکون کوچک','2'],['ET033','ET033','سیلیکون بزرگ','2'],
  ['CAT-F6DA029B-2','ET058','تایوک چاپدار تروکار سایز 5','1'],
 ])bom.run('B1-'+code,'BPD5-BOM1',name,code,id,qty);

 f.sql.exec(`
  INSERT INTO warehouses(id,code,name) VALUES('raw','WH-RAW','انبار مواد اولیه');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES
   ('RAW-ET026','raw','ET026','شیر','عدد',4000),('RAW-ET023','raw','ET023','کانولا سایز 5','عدد',4000),
   ('RAW-ET027','raw','ET027','مغزی','عدد',4000),('RAW-ET028','raw','ET028','در کانولا سایز 5','عدد',4000),
   ('RAW-ET032','raw','ET032','سیلیکون کوچک','عدد',4000),('RAW-ET033','raw','ET033','سیلیکون بزرگ','عدد',4000),
   ('RAW-ET009','raw','ET009','تیغ سایز 5','عدد',500),('RAW-ET004','raw','ET004','شفت استیل سایز 5','عدد',500),
   ('RAW-ET058','raw','CAT-F6DA029B-2','تایوک چاپدار تروکار سایز 5','عدد',2000);
  INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number) VALUES
   ('STK-CANN-1','assembly','پیش تولید کانولا سایز 5','assembly_module','عدد',145,'LOT-SECRET-C1'),
   ('STK-CANN-2','assembly','پیش تولید کانولا سایز 5','assembly_module','عدد',200,'LOT-SECRET-C2'),
   ('STK-MAN-1','assembly','ماندرن استیل سایز 5','assembly_module','عدد',200,'LOT-SECRET-M1'),
   ('STK-MAN-2','assembly','ماندرن استیل سایز 5','assembly_module','عدد',200,'LOT-SECRET-M2'),
   ('STK-MAN-3','assembly','ماندرن استیل سایز 5','assembly_module','عدد',200,'LOT-SECRET-M3'),
   ('STK-MAN-4','assembly','ماندرن استیل سایز 5','assembly_module','عدد',200,'LOT-SECRET-M4'),
   ('STK-MAN-5','assembly','ماندرن استیل سایز 5','assembly_module','عدد',150,'LOT-SECRET-M5'),
   ('STK-MAN-BASE','assembly','ماندرن استیل سایز 5','assembly_module','عدد',1419,''),
   ('STK-MAN-PC','assembly','ماندرن پلی کربنات سایز 5','assembly_module','عدد',84,'LOT-SECRET-PC'),
   ('STK-READY-5D','assembly','بسته بندی سایز 5 دوقلو','assembly_module','عدد',66,'LOT-SECRET-R5');
  INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES
   ('STK-CANN-1','BPD5-TREE','trocar:پیش تولید کانولا سایز 5'),
   ('STK-CANN-2','BPD5-TREE','trocar:پیش تولید کانولا سایز 5'),
   ('STK-MAN-1','BPD5-TREE','trocar:ماندرن استیل سایز 5'),
   ('STK-MAN-2','BPD5-TREE','trocar:ماندرن استیل سایز 5'),
   ('STK-MAN-3','BPD5-TREE','trocar:ماندرن استیل سایز 5'),
   ('STK-MAN-4','BPD5-TREE','trocar:ماندرن استیل سایز 5'),
   ('STK-MAN-5','BPD5-TREE','trocar:ماندرن استیل سایز 5'),
   ('STK-MAN-BASE','BPD5-TREE','trocar:ماندرن استیل سایز 5'),
   ('STK-MAN-PC','BPD5-TREE','trocar:ماندرن پلی کربنات سایز 5'),
   ('STK-READY-5D','BPD5-TREE','trocar:بسته بندی سایز 5 دوقلو');
  INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name,created_at)
  VALUES('PLAN-BPD5','AP-1405-09','آذر ۱۴۰۵','تروکار 5 دوقلو','BPD5','BPD5-BOM1',1,2000,'1405/09/01','1405/09/25','test','test','2026-12-01');
 `);
}

test('WH-ASSEMBLY preproduction renders open in announcement and collapsible in monthly views across 1280 and 390 light/dark',{timeout:180000},async()=>{
 const f=shortageFixture();
 const out=process.env.BPA_BROWSER_ARTIFACT_ROOT||resolve('output/production-plan-preproduction');
 mkdirSync(out,{recursive:true});
 seedBpd5PreproductionScenario(f);
 const before=f.sql.prepare('SELECT total_changes() n').get().n;
 const writes=[];
 const server=await createServer({
  configFile:false,
  root:fileURLToPath(new URL('../',import.meta.url)),
  cacheDir:resolve(out,'vite'),
  css:{postcss:{plugins:[]}},
  plugins:[react(),{
   name:'actual-preproduction-api',
   configureServer(devServer){
    devServer.middlewares.use(async(req,res,next)=>{
     if(!req.url?.startsWith('/api/'))return next();
     try{
      if(req.method!=='GET'){writes.push(req.method);throw Error('GET only');}
      if(!req.url.startsWith('/api/production-plan-shortages'))throw Error('Unexpected API');
      const result=await f.route.GET(f.request(req.url,'SYN-planner'));
      res.statusCode=result.status;
      res.setHeader('content-type','application/json');
      res.end(await result.text());
     }catch(error){
      res.statusCode=500;
      res.end(JSON.stringify({error:error.message}));
     }
    });
   },
  }],
  server:{host:'127.0.0.1',port:0,watch:{ignored:['**/output/**']}},
  optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']},
 });
 let browser;
 try{
  await server.listen();
  const base='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});

  for(const width of [1280,390]){
   const page=await browser.newPage({viewport:{width,height:960}});
   const errors=[];
   page.on('pageerror',cause=>errors.push(cause.message));
   await page.goto(base+'/tests/fixtures/production-plan-preproduction.html',{waitUntil:'networkidle'});

   const announcement=page.locator('[data-test-announcement]');
   const panel=announcement.locator('[data-preproduction-panel]');
   await panel.waitFor({state:'visible'});
   const viewSelector=width>=1200?'.preproduction-table-wrap':'.preproduction-mobile-cards';
   const activeView=panel.locator(viewSelector);
   await activeView.getByText('شاخهٔ ماندرن استیل',{exact:false}).first().waitFor({state:'visible'});
   assert.equal(await announcement.locator('[data-preproduction-details]').count(),0);

   // Summary KPI cards and branch data match real BPD-5 steel calculation.
   const panelText=await panel.innerText();
   const otherHeading=width>=1200?'سایر موجودی‌های هم‌محصول':'سایر هم‌محصول در مونتاژ';
   for(const expected of ['پیش‌تولیدهای موجود در مونتاژ','تأمین مستقیم از انبار مونتاژ','مانده برای ساخت از قطعهٔ خام','۵ مرحله','۱٬۳۴۵ واحد','۱٬۶۵۵ عدد کانولا',otherHeading,'بسته بندی سایز 5 دوقلو','ماندرن پلی کربنات سایز 5']){
    assert.ok(panelText.includes(expected),`missing "${expected}" at width ${width}`);
   }
   assert.doesNotMatch(await page.locator('body').innerText(),/LOT-SECRET|STK-SECRET/);
   assert.equal(await page.locator('html').getAttribute('dir'),'rtl');

   if(width>=1200){
    const visibility=await panel.evaluate(node=>({
     table:getComputedStyle(node.querySelector('.preproduction-table-wrap')).display,
     mobile:getComputedStyle(node.querySelector('.preproduction-mobile-cards')).display,
     cols:node.querySelectorAll('.preproduction-table thead th').length,
    }));
    assert.notEqual(visibility.table,'none');
    assert.equal(visibility.mobile,'none');
    assert.equal(visibility.cols,7);
    await announcement.screenshot({path:`${out}/announcement-desktop-${width}.png`});
   }else{
    const visibility=await panel.evaluate(node=>({
     table:getComputedStyle(node.querySelector('.preproduction-table-wrap')).display,
     mobile:getComputedStyle(node.querySelector('.preproduction-mobile-cards')).display,
     cards:node.querySelectorAll('.preproduction-m-card').length,
     overflow:document.documentElement.scrollWidth>window.innerWidth,
    }));
    assert.equal(visibility.table,'none');
    assert.notEqual(visibility.mobile,'none');
    assert.equal(visibility.cards,7);
    assert.equal(visibility.overflow,false,'mobile horizontal overflow detected');
    await announcement.screenshot({path:`${out}/announcement-mobile-${width}.png`});
   }

   // Uniform Vazir weight 400 across headings, numbers, and pills.
   const weights=await panel.evaluate(node=>[...node.querySelectorAll('.preproduction-kpi-val,.preproduction-table th,.preproduction-stage-title,.preproduction-m-stat b,.preproduction-pill')].map(el=>getComputedStyle(el).fontWeight));
   assert.ok(weights.length>0&&weights.every(w=>w==='400'),`expected uniform 400 fontWeight, got ${[...new Set(weights)].join(',')}`);

   // Monthly sections start collapsed by default and open cleanly on click.
   const orderMonthly=page.locator('[data-test-order-monthly]');
   const orderPreDetails=orderMonthly.locator('[data-preproduction-details]');
   await orderPreDetails.waitFor({state:'attached'});
   assert.equal(await orderPreDetails.getAttribute('open'),null);
   await orderPreDetails.locator('> summary').click();
   assert.notEqual(await orderPreDetails.getAttribute('open'),null);
   await orderPreDetails.locator(viewSelector).getByText('شاخهٔ کانولا',{exact:false}).first().waitFor({state:'visible'});

   const planMonthly=page.locator('[data-test-plan-monthly]');
   const outerPlanDetails=planMonthly.locator('details').first();
   await outerPlanDetails.locator('> summary').click();
   const nestedPreDetails=planMonthly.locator('[data-preproduction-details]');
   await nestedPreDetails.waitFor({state:'visible'});
   assert.equal(await nestedPreDetails.getAttribute('open'),null);
   await nestedPreDetails.locator('> summary').click();
   assert.notEqual(await nestedPreDetails.getAttribute('open'),null);
   await nestedPreDetails.locator(viewSelector).getByText('ماندرن استیل سایز 5',{exact:false}).first().waitFor({state:'visible'});

   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,`overflow after expand at ${width}`);
   if(width>=1200){
    await orderMonthly.screenshot({path:`${out}/monthly-expanded-${width}.png`});
    await page.locator('[data-theme-toggle]').click();
    await page.waitForFunction(()=>document.documentElement.dataset.bpaTheme==='dark');
    const darkSamples=await panel.evaluate(node=>{
     const channels=v=>[...v.matchAll(/[\d.]+/g)].map(Number);
     const lum=([r,g,b])=>[r,g,b].reduce((s,c,i)=>{const u=c/255;return s+[0.2126,0.7152,0.0722][i]*(u<=0.04045?u/12.92:((u+0.055)/1.055)**2.4);},0);
     const over=([r,g,b,a=1],under)=>[r,g,b].map((c,i)=>c*a+under[i]*(1-a));
     const bgOf=el=>{
      const layers=[];
      for(let n=el;n;n=n.parentElement){
       const c=channels(getComputedStyle(n).backgroundColor);
       layers.push(c);
       if(c.length===3||c[3]===1)break;
      }
      return layers.reduceRight((under,c)=>over(c,under),[255,255,255]);
     };
     const checkPair=(surfaceSel,textSel)=>{
      const s=node.querySelector(surfaceSel),t=node.querySelector(textSel);
      const bg=bgOf(s),fg=over(channels(getComputedStyle(t).color),bg);
      const lBg=lum(bg),lFg=lum(fg);
      return {surfaceSel,bgLuminance:lBg,contrast:(Math.max(lBg,lFg)+0.05)/(Math.min(lBg,lFg)+0.05)};
     };
     return [
      checkPair('.preproduction-kpi-card','.preproduction-kpi-val'),
      checkPair('.preproduction-table tbody th','.preproduction-table tbody th .preproduction-stage-title'),
      checkPair('.preproduction-other-row th','.preproduction-other-row th .preproduction-stage-title'),
     ];
    });
    for(const item of darkSamples){
     assert.ok(item.bgLuminance<0.2,`dark surface too light for ${item.surfaceSel}: ${item.bgLuminance}`);
     assert.ok(item.contrast>=4.5,`dark contrast too low for ${item.surfaceSel}: ${item.contrast}`);
    }
    await announcement.screenshot({path:`${out}/announcement-dark-${width}.png`});
   }
   assert.deepEqual(errors,[]);
   await page.close();
  }
  assert.deepEqual(writes,[]);
  assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);
 }finally{
  await browser?.close();
  await server.close();
  f.close();
 }
});
