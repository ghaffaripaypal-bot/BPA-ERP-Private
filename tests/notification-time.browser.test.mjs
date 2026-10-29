import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4185';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Local preview only');
const output=new URL('../output/notification-time/',import.meta.url);await mkdir(output,{recursive:true});
for(const width of [1440,390])test('notification time and order at '+width,async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/tests/fixtures/notification-time.html');await page.locator('.notification-item').first().waitFor();
 assert.deepEqual(await page.locator('.notification-item>b').allTextContents(),['پاسخ جدید','تحویل قطعات','درخواست قدیمی','زمان نامشخص']);
 assert.match(await page.locator('.notification-item i').nth(0).innerText(),/۱۷:۱۵/);assert.match(await page.locator('.notification-item i').nth(1).innerText(),/۱۷:۰۰/);assert.match(await page.locator('.notification-item i').nth(2).innerText(),/۱۱:۳۰/);assert.match(await page.locator('.notification-item i').nth(3).innerText(),/نامشخص/);
 const before=await page.locator('.notification-item>b').allTextContents();await page.locator('.notification-item').nth(1).click();assert.deepEqual(await page.locator('.notification-item>b').allTextContents(),before);assert.match(await page.locator('.notification-item i').nth(1).innerText(),/خوانده‌شده/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);const panel=await page.locator('.notification-popover').boundingBox();assert.ok(panel&&panel.x>=0&&panel.x+panel.width<=width);assert.deepEqual(errors,[]);
 await page.screenshot({path:fileURLToPath(new URL('notifications-'+width+'.png',output)),fullPage:true});
 assert.deepEqual(await page.locator('.role-home-notices li b').allTextContents(),before.filter(title=>title!=='زمان نامشخص'));assert.match(await page.locator('.role-home-notices li small').first().innerText(),/۱۷:۱۵/);
 await page.getByRole('button',{name:'بستن اعلان‌ها',exact:true}).click();assert.equal(await page.locator('.notification-popover').count(),0);await page.getByRole('button',{name:'اعلان‌ها',exact:true}).click();await page.getByRole('button',{name:'علامت‌گذاری همه به‌عنوان خوانده‌شده'}).click();assert.equal(await page.locator('.notification-item.unread').count(),0);assert.deepEqual(await page.locator('.notification-item>b').allTextContents(),before);
 await page.close();}finally{await browser.close();}
});
