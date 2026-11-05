import {readFileSync} from 'node:fs';
import ts from 'typescript';

// Execute expressions and handlers from the actual extracted component. Missing
// declarations are errors; no snapshot or duplicate selection implementation.
function component(file) {
  const text=readFileSync(new URL(`../../app/components/workspaces/${file}.tsx`,import.meta.url),'utf8');
  const source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const declaration=source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===file);
  if(!declaration?.body)throw Error(`Missing production component ${file}`);
  return {source,body:declaration.body};
}
function execute(expression,dependencies) {
  const code=ts.transpileModule(`exports.value=(${expression});`,{fileName:'component.tsx',compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
  const result={};new Function('exports',...Object.keys(dependencies),code)(result,...Object.values(dependencies));
  return result.value;
}
function binding(file,name) {
  const {source,body}=component(file);
  for(const statement of body.statements)if(ts.isVariableStatement(statement))for(const declaration of statement.declarationList.declarations){
    if(ts.isIdentifier(declaration.name)&&declaration.name.text===name)return {expression:declaration.initializer.getText(source)};
    if(ts.isArrayBindingPattern(declaration.name)&&declaration.name.elements[0]?.name?.getText(source)===name){
      const hook=declaration.initializer.expression.getText(source);
      if(!['useState','useDraftState'].includes(hook))throw Error(`Unsupported state hook ${file}.${name}: ${hook}`);
      const initial=declaration.initializer.arguments[hook==='useDraftState'?2:0];
      if(!initial)throw Error(`Missing state initializer ${file}.${name}`);
      return {expression:initial.getText(source),setter:declaration.name.elements[1].name.getText(source)};
    }
  }
  throw Error(`Missing production binding ${file}.${name}`);
}
export function workspaceBinding(file,name,dependencies={}) {return execute(binding(file,name).expression,dependencies);}
export function workspaceState(file,name,dependencies={}) {const value=workspaceBinding(file,name,dependencies);return typeof value==='function'?value():value;}
export function workspaceFunction(file,name,dependencies={}) {
  const text=readFileSync(new URL(`../../app/components/workspaces/${file}.tsx`,import.meta.url),'utf8');
  const source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const declaration=source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name);
  if(!declaration)throw Error(`Missing production function ${file}.${name}`);
  return execute(`(()=>{${declaration.getText(source).replace(/^export /,'')};return ${name};})()`,dependencies);
}
export function workspaceEffect(file,needle,dependencies={}) {
  const {source,body}=component(file);
  const callbacks=body.statements.filter(statement=>ts.isExpressionStatement(statement)&&ts.isCallExpression(statement.expression)&&statement.expression.expression.getText(source)==='useEffect')
    .map(statement=>statement.expression.arguments[0].getText(source)).filter(text=>text.includes(needle));
  if(callbacks.length!==1)throw Error(`Expected one real effect for ${file}.${needle}, got ${callbacks.length}`);
  return execute(callbacks[0],dependencies)();
}
export function workspaceElements(file,tag,attributeText,dependencies={}) {
  const {source,body}=component(file),matches=[];
  function visit(node) {
    const opening=ts.isJsxElement(node)?node.openingElement:ts.isJsxSelfClosingElement(node)?node:null;
    if(opening?.tagName.getText(source)===tag&&opening.attributes.getText(source).includes(attributeText))matches.push(execute(node.getText(source),dependencies));
    ts.forEachChild(node,visit);
  }
  visit(body);if(!matches.length)throw Error(`Missing real JSX ${file}.${tag}.${attributeText}`);return matches;
}
export function workspaceSelectionAfterEffects(file,name,dependencies={},value=workspaceState(file,name,dependencies)) {
  const {source,body}=component(file),{setter}=binding(file,name);
  if(!setter)throw Error(`Not a state binding: ${name}`);
  for(const statement of body.statements){
    if(!ts.isExpressionStatement(statement)||!ts.isCallExpression(statement.expression)||statement.expression.expression.getText(source)!=='useEffect')continue;
    const callback=statement.expression.arguments[0],text=callback.getText(source);
    if(!new RegExp(`\\b${setter}\\s*\\(`).test(text))continue;
    execute(text,{...dependencies,[name]:value,[setter]:next=>{value=typeof next==='function'?next(value):next;}})();
  }
  return value;
}
