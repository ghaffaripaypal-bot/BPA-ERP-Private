import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css=fs.readFileSync(new URL('../app/login.css',import.meta.url),'utf8');
const page=fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');

test('login welcome title uses the self-hosted full Vazirmatn Regular face, scoped to the title',()=>{
 assert.match(css,/@font-face\{font-family:"BPA-Login-Heading";font-weight:400;[^}]*src:url\("\/fonts\/Vazirmatn-Regular\.ttf"\)/);
 assert.match(css,/\.lg h1\.lg-title\{[^}]*font-family:"BPA-Login-Heading",var\(--lg-font\)!important[^}]*font-weight:400/);
 assert.match(css,/--lg-font:"BPA-Login","BPA-Vazir",Vazirmatn/);
 assert.ok(fs.existsSync(new URL('../public/fonts/Vazirmatn-Regular.ttf',import.meta.url)));
 assert.doesNotMatch(css,/url\([^)]*(?:bold|black)/i);
 const globalCss=fs.readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
 assert.match(globalCss,/@layer bpa-type-policy\s*\{[^}]*font-weight: 400 !important;[^}]*font-synthesis-weight: none;/);
 assert.match(page,/<h1 className="lg-title">خوش آمدید<\/h1>/);
});

test('login password field keeps LTR value but uses RTL placement for the reveal icon',()=>{
 assert.match(page,/id="login-password"[\s\S]*?dir="ltr"/);
 assert.doesNotMatch(page,/id="login-password"[^>]*?(?:inputMode="numeric"|maxLength=\{12\})/);
 assert.match(page,/setRecoveryError\(/);
 assert.match(page,/className="lg-form-error" role="alert">\{readableError\(recoveryError\)\}/);
 assert.match(css,/\.lg \.lg-control input\[dir="ltr"\][\s\S]*text-align:\s*right/);
 assert.match(css,/\.lg \.lg-control input\[dir="ltr"\][\s\S]*padding-left:\s*52px/);
 assert.match(css,/\.lg \.lg-reveal\{[^}]*inset-inline-end:4px/);
});
