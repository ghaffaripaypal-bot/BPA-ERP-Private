import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build,preview} from 'vite';

const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE ||
  'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

test('actual ModuleForm lets Azizi enter a reason and displays the cancelled record at two widths',{timeout:90000},async t=>{
  const base=await realpath(tmpdir());
  const outDir=await mkdtemp(join(base,'bpa-module-cancellation-'));
  let server,browser;
  t.after(async()=>{
    try{await browser?.close();}finally{try{await server?.close();}finally{
      const target=await realpath(outDir);
      assert.equal(dirname(target),base);
      assert.ok(basename(target).startsWith('bpa-module-cancellation-'));
      await rm(target,{recursive:true,force:true});
    }}
  });
  const config={
    root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,logLevel:'error',css:{postcss:{plugins:[]}},
    build:{outDir,rollupOptions:{input:fileURLToPath(new URL('fixtures/module-regression.html',import.meta.url))}},
  };
  await build(config);
  server=await preview({...config,preview:{host:'127.0.0.1',port:0}});
  browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
  const location=new URL('tests/fixtures/module-regression.html?moduleCancellation=1',server.resolvedUrls.local[0]).href;
  for(const width of [390,1440])await t.test(width+' pixels',async()=>{
    const page=await browser.newPage({viewport:{width,height:900}});
    try{
      await page.goto(location,{waitUntil:'domcontentloaded'});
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
      await page.goto(location.replace('moduleCancellation=1','moduleCancellation='+mode),{waitUntil:'domcontentloaded'});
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
