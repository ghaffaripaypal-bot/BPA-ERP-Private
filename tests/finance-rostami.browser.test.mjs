import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import xlsx from 'xlsx-js-style';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';

const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);

test('a mobile Tehran edit brings the matched older payment form into view',{timeout:120000},async()=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']});
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.goto(server.url+'/tests/fixtures/finance-documents.html?commercial=1');
  await page.getByRole('button',{name:'ویرایش پرداخت تهران فاکتور تهران 54',exact:true}).waitFor();
  const old=page.getByRole('button',{name:'ویرایش پرداخت تهران پرداخت ماه گذشته',exact:true});
  assert.equal(await old.count(),0,'prior month row is beyond the initial display limit');
  await page.getByRole('searchbox',{name:'جست‌وجوی پرداخت تهران'}).fill('پرداخت ماه گذشته');
  await old.click();
  const form=page.getByRole('form',{name:'ثبت پرداخت تهران',exact:true}),party=form.locator('input[name=counterparty]');
  assert.equal(await party.inputValue(),'طرف آزمایشی 1');
  await page.waitForFunction(()=>document.activeElement?.getAttribute('name')==='counterparty',{},{timeout:2000});
  const position=await party.boundingBox();
  assert.ok(position && position.y>=0 && position.y+position.height<=844);
  await form.locator('[name=credit]').fill('2000');
  await form.locator('button.primary').click();
  await page.getByRole('dialog').getByLabel('دلیل اصلاح',{exact:true}).fill('اصلاح آزمایشی');
  await page.getByRole('dialog').getByRole('button',{name:'تأیید و ادامه',exact:true}).click();
  await page.getByText('پرداخت تهران ذخیره و سابقهٔ تغییر ثبت شد.',{exact:true}).waitFor({timeout:3000});
  const updatedRow=page.locator('tbody tr').filter({has:old});
  assert.equal((await updatedRow.locator('td[data-label="پرداخت (ریال)"]').textContent())?.trim(),'۲٬۰۰۰');
 }finally{await browser.close();await server.close();}
});

test('commercial account downloads actual official invoice bounds through the invoice-only gate',{timeout:120000},async()=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']});
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
  await page.goto(server.url+'/tests/fixtures/finance-documents.html?commercial=1&tab=official-invoices');
  const download=page.getByRole('button',{name:'دریافت اکسل فاکتور رسمی',exact:true});
  await page.getByRole('textbox',{name:'از تاریخ فاکتور شمسی',exact:true}).fill('۱۴۰۵/۰۷/۱۷',{timeout:3000});
  assert.equal(await download.isDisabled(),true);
  await page.getByRole('textbox',{name:'تا تاریخ فاکتور شمسی',exact:true}).fill('۱۴۰۵/۰۷/۱۸');
  const [file]=await Promise.all([page.waitForEvent('download',{timeout:5000}),download.click()]);
  const bytes=readFileSync(await file.path());
  const invoice=xlsx.read(bytes,{type:'buffer'}).Sheets['فاکتور رسمی'];
  const rows=xlsx.utils.sheet_to_json(invoice,{header:1});
  assert.deepEqual(rows[0].slice(2),['از تاریخ','1405/07/17','تا تاریخ','1405/07/18']);
  assert.deepEqual(rows.slice(3).map(row=>[row[1],row[4],row[6]]),[
   ['1405/07/18','فاکتور تهران 54',1000],['1405/07/17','فاکتور تهران 53',1000],
  ]);
  assert.equal(invoice.B2.v,2000);
  const archive=xlsx.CFB.read(bytes,{type:'buffer'});
  assert.match(new TextDecoder().decode(xlsx.CFB.find(archive,'/xl/worksheets/sheet1.xml').content),/rightToLeft="1"/);
 }finally{await browser.close();await server.close();}
});
