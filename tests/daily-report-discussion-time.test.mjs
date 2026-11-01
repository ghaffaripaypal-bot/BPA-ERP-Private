import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import ts from 'typescript';

const file=new URL('../app/sections/DailyReportDiscussion.tsx',import.meta.url);
const text=readFileSync(file,'utf8'),source=ts.createSourceFile(file.pathname,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let timeElement;const visit=node=>{if(ts.isJsxElement(node)&&node.openingElement.tagName.getText(source)==='time')timeElement=node;ts.forEachChild(node,visit);};visit(source);
assert.ok(timeElement,'actual discussion timestamp renderer');
function renderedExpression(element){for(const child of element.children){if(ts.isJsxExpression(child)&&child.expression)return child.expression;if(ts.isJsxElement(child)){const expression=renderedExpression(child);if(expression)return expression;}}}
const expression=renderedExpression(timeElement);assert.ok(expression,'actual rendered timestamp expression');
const constants=source.statements.filter(ts.isVariableStatement).map(node=>node.getText(source)).join('\n');
const code=ts.transpileModule(constants+'\nglobalThis.formatDiscussionTime=(createdAt)=>{const message={createdAt};return ('+expression.getText(source)+');};',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const helper=new URL('../app/lib/report-time.mjs',import.meta.url).href;
function formatInZone(TZ,values){
 const script=`import vm from 'node:vm';import {reportInstantIso,formatReportInstant} from ${JSON.stringify(helper)};const context={Intl,Date,reportInstantIso,formatReportInstant};vm.runInNewContext(${JSON.stringify(code)},context);console.log(JSON.stringify(${JSON.stringify(values)}.map(v=>context.formatDiscussionTime(v))));`;
 const child=spawnSync(process.execPath,['--input-type=module','-e',script],{env:{...process.env,TZ},encoding:'utf8',windowsHide:true});
 assert.equal(child.status,0,child.stderr);return JSON.parse(child.stdout);
}
for(const TZ of ['UTC','Europe/Berlin','Asia/Tehran']){
 test('actual discussion renderer preserves known SQLite UTC and full padded seconds in '+TZ,()=>{
  assert.deepEqual(formatInZone(TZ,['2026-10-29 09:00:07','2026-10-29T09:00:07Z','2026-10-29T12:30:07+03:30']),Array(3).fill('۱۴۰۵/۰۸/۰۷ ۱۲:۳۰:۰۷'));
 });
 test('actual discussion renderer leaves unknown, ambiguous and business-date-only values blank in '+TZ,()=>{
  assert.deepEqual(formatInZone(TZ,['','2026-10-29','2026-10-29T09:00:07','2026-02-30 09:00:07','unknown']),Array(5).fill(''));
 });
}
