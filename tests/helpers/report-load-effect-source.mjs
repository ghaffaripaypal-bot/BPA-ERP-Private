import {readFileSync} from 'node:fs';
import ts from 'typescript';

// Exercise the current report transport, independent of tab guards or whitespace.
export function reportLoadEffectSource(){
 const file=ts.createSourceFile('ManagementReportsView.tsx',readFileSync(new URL('../../app/components/workspaces/ManagementReportsView.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const view=file.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='ManagementReportsView');
 const hasLoader=node=>{
  if(ts.isCallExpression(node)&&ts.isIdentifier(node.expression)&&node.expression.text==='loadReportData')return true;
  return ts.forEachChild(node,hasLoader)===true;
 };
 const effects=view?.body?.statements.filter(node=>ts.isExpressionStatement(node)&&ts.isCallExpression(node.expression)&&ts.isIdentifier(node.expression.expression)&&node.expression.expression.text==='useEffect'&&hasLoader(node));
 if(effects?.length!==1)throw Error('Expected one actual ManagementReportsView data-loading effect');
 return effects[0].getText(file);
}
