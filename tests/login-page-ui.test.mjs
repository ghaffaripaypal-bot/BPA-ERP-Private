import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css=fs.readFileSync(new URL('../app/login.css',import.meta.url),'utf8');
const page=fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');

test('login welcome title is forced onto the Vazir login font stack',()=>{
 assert.match(css,/\.lg-title,\s*\.lg-lede,\s*\.lg h1[\s\S]*font-family:\s*var\(--lg-font\)\s*!important/);
 assert.match(css,/\.lg-title\{[^}]*font-weight:800/);
 assert.match(css,/--lg-font:"BPA-Login","BPA-Vazir",Vazirmatn/);
 assert.match(page,/<h1 className="lg-title">خوش آمدید<\/h1>/);
});

test('login password field keeps LTR value but uses RTL placement for the reveal icon',()=>{
 assert.match(page,/id="login-password"[\s\S]*?dir="ltr"/);
 assert.match(css,/\.lg \.lg-control input\[dir="ltr"\][\s\S]*text-align:\s*right/);
 assert.match(css,/\.lg \.lg-control input\[dir="ltr"\][\s\S]*padding-left:\s*52px/);
 assert.match(css,/\.lg \.lg-reveal\{[^}]*inset-inline-end:4px/);
});
