import test from 'node:test';
import assert from 'node:assert/strict';
import {deferShellStyles,prioritizeShellBootstrap} from '../build/prerendered-shell.mjs';

test('the startup shell parses before noncritical styles and retains stylesheet and no-JS fallbacks',()=>{
 const html='<html><head><link rel="stylesheet" href="/app.css" data-precedence="app"/><link rel="modulepreload" href="/app.js"/></head><body><main>در حال بررسی نشست</main></body></html>';
 const result=deferShellStyles(html);
 assert.match(result,/<link rel="stylesheet"[^>]*media="print"[^>]*onload=/);
 assert.match(result,/<noscript><link rel="stylesheet" href="\/app.css" data-precedence="app"\/><\/noscript>/);
 assert.ok(result.includes('<link rel="modulepreload" href="/app.js"/>'));
 assert.ok(result.includes('<body><main>در حال بررسی نشست</main></body>'));
});

test('the actual hydration entry downloads with high priority while unrelated preloads keep their priority',()=>{
 const html='<link rel="modulepreload" fetchPriority="low" href="/_next/static/chunks/index-test.js"/><link rel="modulepreload" fetchPriority="low" href="/_next/static/chunks/other.js"/>';
 assert.equal(prioritizeShellBootstrap(html),'<link rel="modulepreload" fetchPriority="high" href="/_next/static/chunks/index-test.js"/><link rel="modulepreload" fetchPriority="low" href="/_next/static/chunks/other.js"/>');
});
