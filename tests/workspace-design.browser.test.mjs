import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const modulePath=process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href;
test('shared workspace controls preserve RTL, themes, keyboard navigation, draft and busy protection',{timeout:60000},async()=>{
 const {chromium}=await import(modulePath);const browser=await chromium.launch({channel:'chrome',headless:true});
 try{const page=await browser.newPage();await page.goto((process.env.BPA_BROWSER_ORIGIN||'http://127.0.0.1:4185')+'/tests/fixtures/workspace-design.html');await page.getByRole('heading',{name:'ثبت تولید',exact:true}).waitFor();await page.evaluate(()=>document.fonts.ready);await mkdir('output/uiux-p1-preview',{recursive:true});
 for(const width of [1440,390])for(const theme of ['light','dark']){await page.setViewportSize({width,height:1000});await page.evaluate(theme=>document.documentElement.dataset.bpaTheme=theme,theme);const info=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,font:document.fonts.check('14px BPA-Vazir'),targets:[...document.querySelectorAll('.bpa-button,.bpa-subnav button')].map(x=>x.getBoundingClientRect().height)}));assert.equal(info.overflow,false);assert.equal(info.font,true);assert.ok(info.targets.every(x=>x>=44));await page.screenshot({path:`output/uiux-p1-preview/task2-${width}-${theme}.png`});}
 const entry=page.getByRole('tab',{name:'ثبت جدید'}),history=page.getByRole('tab',{name:'سوابق'});await entry.focus();await page.keyboard.press('ArrowLeft');assert.equal(await history.evaluate(x=>document.activeElement===x),true);assert.equal(await entry.getAttribute('aria-selected'),'true');await page.keyboard.press('Enter');assert.equal(await history.getAttribute('aria-selected'),'true');await page.getByRole('textbox',{name:'توضیحات'}).fill('متن محفوظ');await entry.click();assert.equal(await page.getByRole('textbox',{name:'توضیحات'}).inputValue(),'متن محفوظ');await page.getByRole('button',{name:'ثبت فعالیت',exact:true}).click();assert.equal(await page.getByRole('button',{name:'در حال ثبت',exact:true}).isDisabled(),true);assert.match(await page.getByRole('status').last().textContent(),/تعداد ثبت: 1/);
 }finally{await browser.close();}
});
