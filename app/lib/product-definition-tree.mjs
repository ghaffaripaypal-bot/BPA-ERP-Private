export function findModuleTreeChild(index, parent, input) {
 if (input.catalogItemId) return undefined;
 const child = index.get(input.moduleId || parent.family+':'+input.name);
 return child?.family===parent.family && child.kind==='module' && child.name===input.name ? child : undefined;
}

function reaches(index, module, target, visited=new Set()) {
 if (module.id===target) return true;
 if (visited.has(module.id)) return false;
 visited.add(module.id);
 return module.inputs.some(input=>{
  const child=findModuleTreeChild(index,module,input);
  return child&&reaches(index,child,target,visited);
 });
}

export function moveModuleTreeInput(modules, sourceId, sourceIndex, destinationId, beforeIndex) {
 const index=new Map(modules.map(module=>[module.id,module]));
 const source=index.get(sourceId),destination=index.get(destinationId);
 const input=source?.inputs[sourceIndex];
 if(!input||source.kind!=='module'||destination?.kind!=='module'||source.family!==destination.family)
  throw Error('جزء فقط بین مرحله‌های قابل ویرایش همان خانواده جابه‌جا می‌شود.');
 const siblings=source===destination?destination.inputs.filter((_,index)=>index!==sourceIndex):[...destination.inputs];
 let moved=input;
 if(source!==destination){
  const child=findModuleTreeChild(index,source,input);
  if(!child&&!input.catalogItemId)throw Error('پیش از جابه‌جایی، قطعه را به شناسنامهٔ موجود کاتالوگ وصل کنید.');
  if(child&&reaches(index,child,destination.id))throw Error('این جابه‌جایی در تعریف ماژول چرخه ایجاد می‌کند.');
  if(siblings.some(row=>row.name===input.name||(input.catalogItemId&&row.catalogItemId===input.catalogItemId)))
   throw Error('این جزء از قبل در مرحلهٔ مقصد وجود دارد.');
  if(child&&!input.moduleId)moved={...input,moduleId:child.id};
 }
 const position=beforeIndex===undefined?siblings.length:
  Math.min(Math.max(0,beforeIndex-(source===destination&&beforeIndex>sourceIndex?1:0)),siblings.length);
 siblings.splice(position,0,moved);
 return modules.map(module=>module===destination?{...module,inputs:siblings}:
  module===source?{...module,inputs:source.inputs.filter((_,index)=>index!==sourceIndex)}:module);
}
