import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE ||
  'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

test('actual ModuleForm lets Azizi enter a reason and displays the cancelled record at two widths',{timeout:90000},async t=>{
  const server=await createServer({
    root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,appType:'spa',logLevel:'error',
    css:{postcss:{plugins:[]}},optimizeDeps:{noDiscovery:true,entries:['tests/fixtures/module-regression.html'],include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
    server:{host:'127.0.0.1',port:0},
  });
  await server.listen();
  t.after(()=>server.close());
  const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
  t.after(()=>browser.close());
  const location='http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/module-regression.html?moduleCancellation=1';
  for(const width of [390,1440])await t.test(width+' pixels',async()=>{
    const page=await browser.newPage({viewport:{width,height:900}});
    try{
      await page.goto(location);
      const own=page.getByRole('row',{name:/قطعه ثبت خود/});
      const other=page.getByRole('row',{name:/قطعه ثبت همکار/});
      await own.getByRole('button',{name:'ابطال ثبت',exact:true}).click();
      assert.equal(await other.getByRole('button',{name:'ابطال ثبت',exact:true}).count(),0);
      const dialog=page.getByRole('dialog',{name:'ابطال ثبت ماژول'});
      const reason=dialog.getByRole('textbox',{name:'علت ابطال'});
      const confirm=dialog.getByRole('button',{name:'تأیید ابطال'});
      assert.equal(await reason.evaluate(node=>document.activeElement===node),true);
      assert.equal(await confirm.isDisabled(),true);
      await reason.fill('تعداد ثبت آزمایشی اشتباه بود');
      await confirm.click();
      await own.getByText('ابطال‌شده',{exact:true}).waitFor();
      assert.equal(await own.getByRole('button',{name:'ابطال ثبت',exact:true}).count(),0);
      await own.getByText('دلیل ابطال',{exact:true}).click();
      assert.equal(await own.getByText('تعداد ثبت آزمایشی اشتباه بود',{exact:true}).isVisible(),true);
      const payload=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('module-cancellation-post')||'null'));
      assert.deepEqual(payload,{action:'cancel-own-registration',id:'MOD-OWN',expectedRevision:2,reason:'تعداد ثبت آزمایشی اشتباه بود'});
    }finally{await page.close();}
  });
  for(const mode of ['owner','factory','other'])await t.test(mode+' monitoring in module history',async()=>{
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    try{
      await page.goto(location.replace('moduleCancellation=1','moduleCancellation='+mode));
      const row=page.getByRole('row',{name:/قطعه ثبت خود/});
      await row.getByText('ابطال‌شده',{exact:true}).waitFor();
      assert.equal(await row.getByRole('button',{name:'ابطال ثبت',exact:true}).count(),0);
      if(mode==='other')assert.equal(await row.getByText('دلیل ابطال',{exact:true}).count(),0);
      else {
        await row.getByText('دلیل ابطال',{exact:true}).click();
        assert.equal(await row.getByText('تعداد ثبت آزمایشی اشتباه بود',{exact:true}).isVisible(),true);
      }
    }finally {await page.close();}
  });
});
