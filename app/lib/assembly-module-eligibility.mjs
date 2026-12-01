import source from '../data/assembly-module-source.json' with {type:'json'};
const norm=value=>String(value||'').replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[يى]/g,'ی').replace(/ك/g,'ک').trim().replace(/[\s‌]+/g,' ').toLowerCase();
export function assemblyModuleFamily(product){const name=norm(product);if(/jnj|تیتان/.test(name))return '';if(/استپلر|stapler/.test(name)&&/60\s*p/.test(name))return 'stapler';if(/تروکار|trocar/.test(name))return 'trocar';if(/کلیپس|hemoclip/.test(name))return 'clips';return '';}
export const usesAssemblyMarking=(product,module)=>assemblyModuleFamily(product)==='stapler'&&['لیزر لوله','لیزر کارتریج','لیزر فک فلزی'].includes(module);
export function canCorrectDirectModuleIdentity(definition,receipt){
 return definition.kind==='module'&&!definition.reusePredecessor&&!receipt.referenceSources?.length&&!receipt.tracePairIds?.length;
}
const size=n=>/(?:^|\D)(5|10|12)(?:\D|$)/.exec(norm(n))?.[1]||'';
const clipSize=value=>{const n=norm(value);return /ایکس|xlarge|\bxl\b/.test(n)?'xl':/مدیوم|medium|\bm\b/.test(n)?'m':/لارج|large|\bl\b/.test(n)?'l':'';};
const optical=n=>/اپتیک|optic/.test(norm(n));
const dual=n=>/دوقلو|دابل|double/.test(norm(n));
const single=n=>/سینگل|single/.test(norm(n));
const steel=n=>/استیل|steel/.test(norm(n));
const valve=n=>/ولو\s*(?:یک|1)\s*تکه/.test(norm(n))?'one':/ولو\s*(?:4|چهار)\s*تکه/.test(norm(n))?'four':'';
/** Packaging rows determine eligibility only, never material consumption. */
export function eligibleAssemblyModules(modules,product){
 const family=assemblyModuleFamily(product);if(!family)return [];
 if(family==='stapler')return modules.filter(m=>m.family===family);
 if(family==='trocar'&&optical(product)&&dual(product))return [];
 const s=source.sources.find(s=>s.family===family),roots=new Set(s.rows.map(r=>r.ParentItemCode.trim()).filter(n=>/^بسته[\s‌]*بندی/.test(n)));
 const shared=norm(product)===`تروکار ${size(product)}`;
 const matching=[...roots].filter(root=>{
  if(family==='clips')return Boolean(clipSize(product))&&clipSize(root)===clipSize(product);
  if(optical(root)!==optical(product))return false;
  if(!optical(product)&&(!size(product)||size(root)!==size(product)))return false;
  if((single(product)&&dual(root))||(dual(product)&&single(root)))return false;
  if(!shared&&steel(product)!==steel(root))return false;
  return !valve(product)||valve(product)===valve(root);
 });
 const index=new Map(modules.filter(m=>m.family===family).map(m=>[norm(m.name),m])),visited=new Set();
 function visit(name){const m=index.get(norm(name));if(!m||visited.has(m.id))return;visited.add(m.id);for(const i of m.inputs)if(i.quantity>0&&!i.catalogItemId)visit(i.name);for(const n of m.references)visit(n);}
 for(const row of s.rows.filter(r=>matching.includes(r.ParentItemCode.trim())&&r.QtyPer>0)){
  let name=row.ComponentItemCode;
  if(optical(product))name=name.replace('پرس التراسونیک سایز 12','پرس التراسونیک اپتیکال');
  visit(name);
 }
 return modules.filter(m=>visited.has(m.id));
}
