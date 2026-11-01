import {readAppPageSource} from './app-page-source.mjs';
import fs from 'node:fs';
import ts from 'typescript';
import React from 'react';
import {createRequire} from 'node:module';
import {formatReportInstant} from '../../app/lib/report-time.mjs';
import {displayClockLabel} from '../../app/lib/display-clock.mjs';
import {readableError} from '../../app/lib/ui-feedback.mjs';
const require=createRequire(import.meta.url);
// Execute the production functions, including their real hooks. This adapter
// supplies module imports only; it never mirrors the alert predicates or counts.
export function loadSystemAlerts(pageText=readAppPageSource()){
 const source=ts.createSourceFile('page.tsx',pageText,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const nodes=['DataFeedback','SystemAlertsView'].map(name=>source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name));
 if(nodes.some(n=>!n))throw Error('Production alert component was not found');
 const code=ts.transpileModule(nodes.map(n=>n.getText(source)).join('\n')+'\nexports.SystemAlertsView=SystemAlertsView;', {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const result={},deps={...React,formatReportInstant,displayClockLabel,readableError,formatNumber:value=>Number(value).toLocaleString('fa-IR')};
 new Function('require','exports',...Object.keys(deps),code)(require,result,...Object.values(deps));
 return result.SystemAlertsView;
}
