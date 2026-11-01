import test from 'node:test';
import assert from 'node:assert/strict';
import {deferShellStyles,prioritizeShellBootstrap,requestedWorkspaceCode,workspaceCodePreloads} from '../build/prerendered-shell.mjs';

test('the startup shell parses before noncritical styles and retains stylesheet and no-JS fallbacks',()=>{
 const html='<html><head><link rel="stylesheet" href="/app.css" data-precedence="app"/><link rel="modulepreload" href="/app.js"/></head><body><main>در حال بررسی نشست</main></body></html>';
 const result=deferShellStyles(html);
 assert.match(result,/<link rel="stylesheet"[^>]*media="print"[^>]*onload=/);
 assert.match(result,/<noscript><link rel="stylesheet" href="\/app.css" data-precedence="app"\/><\/noscript>/);
 assert.ok(result.includes('<link rel="modulepreload" href="/app.js"/>'));
 assert.ok(result.includes('<body><main>در حال بررسی نشست</main></body>'));
});

test('selected public code preload follows static dependencies and excludes dynamic libraries and other workspaces',()=>{
 const manifest={
  'app/components/workspaces/PerformanceReviewView.tsx':{file:'_next/static/chunks/performance.js',imports:['shared'],dynamicImports:['xlsx']},
  'app/components/workspaces/ManagementReportsView.tsx':{file:'_next/static/chunks/reports.js',imports:['private'],dynamicImports:['payroll']},
  'app/components/AuditReport.tsx':{file:'_next/static/chunks/audit.js',imports:['shared']},
  shared:{file:'_next/static/chunks/shared.js'},private:{file:'_next/static/chunks/private.js',imports:['shared']},
  xlsx:{file:'_next/static/chunks/xlsx.js'},payroll:{file:'_next/static/chunks/payroll.js'},
 };
 assert.deepEqual(workspaceCodePreloads(manifest),{
  performance:['_next/static/chunks/performance.js','_next/static/chunks/shared.js'],
  reports:['_next/static/chunks/reports.js','_next/static/chunks/private.js','_next/static/chunks/shared.js'],
  audit:['_next/static/chunks/audit.js','_next/static/chunks/shared.js'],
 });
});

test('code-only startup intent uses only the same explicit URL views and audit tab as Home',()=>{
 assert.deepEqual(requestedWorkspaceCode('?view=performance'),['performance']);
 assert.deepEqual(requestedWorkspaceCode('?view=reports&report=audit'),['reports','audit']);
 assert.deepEqual(requestedWorkspaceCode('?view=reports&report=inventory'),['reports']);
 for(const search of ['', '?view=system-alerts','?view=unknown','?view=https://external.invalid/x','?report=audit'])assert.deepEqual(requestedWorkspaceCode(search),[]);
});

test('the actual hydration entry downloads with high priority while unrelated preloads keep their priority',()=>{
 const html='<link rel="modulepreload" fetchPriority="low" href="/_next/static/chunks/index-test.js"/><link rel="modulepreload" fetchPriority="low" href="/_next/static/chunks/other.js"/>';
 assert.equal(prioritizeShellBootstrap(html),'<link rel="modulepreload" fetchPriority="high" href="/_next/static/chunks/index-test.js"/><link rel="modulepreload" fetchPriority="low" href="/_next/static/chunks/other.js"/>');
});
