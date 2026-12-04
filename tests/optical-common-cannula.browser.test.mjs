import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {
  opticalCommonCannulaFixture,opticalProduct,commonCannulaStages,unrelatedTwelveStage,
} from './fixtures/optical-common-cannula.mjs';

test('real optical ModuleForm reads the three approved size 12 stages from the operational API',{timeout:90000},async t=>{
  const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
  const f=await opticalCommonCannulaFixture();
  t.after(()=>f.sql.close());
  const root=fileURLToPath(new URL('../',import.meta.url));
  const server=await createServer({root,configFile:false,appType:'spa',logLevel:'error',css:{postcss:{plugins:[]}},
    cacheDir:fileURLToPath(new URL('../output/optical-common-cannula-vite/',import.meta.url)),
    optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
    server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});
  await server.listen();
  t.after(()=>server.close());
  const browser=await chromium.launch({headless:true});
  t.after(()=>browser.close());
  const url='http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/assembly-module-form.html?actor=azizi&optical';
  for(const width of [1440,390]) await t.test(String(width),async()=>{
    const page=await browser.newPage({viewport:{width,height:1100}});
    try{
      await page.route('**/api/**',async route=>{
        const requestUrl=new URL(route.request().url());
        if(requestUrl.searchParams.has('optionsFor')){
          const response=await f.dispatch(requestUrl.pathname+requestUrl.search);
          return route.fulfill({status:response.status,json:await response.json()});
        }
        return route.fulfill({json:{definitions:[],records:[],items:[],products:[],warehouses:[],events:[],personnel:[],shifts:[],policy:{}}});
      });
      await page.goto(url);
      const form=page.locator('.module-form');
      await form.getByLabel('محصول',{exact:true}).selectOption(opticalProduct);
      const select=form.locator('select[name="moduleName"]');
      await select.locator('option[value="'+commonCannulaStages[0]+'"]').waitFor({state:'attached'});
      const options=await select.locator('option').evaluateAll(rows=>rows.map(row=>row.value));
      for(const stage of commonCannulaStages)assert.equal(options.filter(value=>value===stage).length,1);
      assert.equal(options.includes(unrelatedTwelveStage),false);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      if(process.env.BPA_OPTICAL_EVIDENCE){
        // Make the native select's options visible in a headless screenshot.
        await select.evaluate(field=>{field.size=Math.max(9,field.options.length+2);field.style.height='auto';});
        await select.locator('xpath=..').screenshot({path:process.env.BPA_OPTICAL_EVIDENCE+'/02-after-'+width+'.png'});
      }
    }finally{
      await page.close();
    }
  });
});
