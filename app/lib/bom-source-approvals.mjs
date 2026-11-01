import {safeBomAmount} from './bom-amount.mjs';
const normalize=value=>String(value||'').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\u200c/g,' ').replace(/\s+/g,' ').trim();
const blankCode=value=>['','/','—','-'].includes(String(value||'').trim());
// Exact issued source rows, reconciled with the original workbooks and existing
// AnbarOnline masters. Cloned or changed BOMs need their own reviewed identity.
const rawApprovals=[
 {revision:'BOM-STP-60P-1',id:'LINE-STP-60P-34',name:'پین پرچ بغل',section:'پرچ بغل',code:'ES018'},
 {revision:'BOM-STP-60P-1',id:'LINE-STP-60P-37',name:'پین پرچ کارتریج',section:'پرچ نهایی هولدر و فک فلزی',code:'ES018'},
 {revision:'BOM-d285ba45',id:'LINE-1e6c342d',name:'لیبل اصالت کالا',section:'بسته بندی',code:'EL002'},
 {revision:'BOM-HMC-XL-1',id:'LINE-HMC-XL-9',name:'برچسب اصالت',section:'بسته بندی XLarge',code:'EL008'},
];
const moduleApprovals=[
 {revision:'BOM-STP-60P-1',id:'LINE-STP-60P-35',name:'پرچ بغل',section:'پرچ نهایی هولدر و فک فلزی',key:'stapler:پرچ بغل',legacyCode:'ES018'},
 {revision:'BOM-STP-60P-1',id:'LINE-STP-60P-36',name:'مونتاژ هولدر فلزی محصول نهایی',section:'پرچ نهایی هولدر و فک فلزی',key:'stapler:مونتاژ هولدر فلزی محصول نهایی',legacyCode:''},
];
const source='تطبیق فایل مرجع و تأیید مدیر ۱۴۰۵/۰۸/۰۱؛ اتصال در خواندن، بدون بازنویسی BOM';
export function approvedBomSource(order,lines,catalog,flow={entities:[],edges:[]}){
 const byKey=new Map(flow.entities.map(e=>[e.entity_key,e])),references=[],approvals=[],issues=[],multipliers=new Map();
 const output=lines.map(original=>{
  const rule=[...rawApprovals,...moduleApprovals].find(r=>r.revision===order.bomRevisionId&&r.id===original.id);if(!rule)return original;
  const problem=reason=>({...original,sourceIssue:reason});
  if(normalize(original.itemName)!==rule.name||normalize(original.section)!==rule.section)return problem('نام یا مرحلهٔ ردیف با مرجع تطبیق مصوب متفاوت است.');
  const bound=original.catalogItemId?catalog.find(c=>c.id===original.catalogItemId):null;
  if(rule.code){
   const matches=catalog.filter(c=>c.code.toUpperCase()===rule.code);
   if(matches.length!==1||(!blankCode(original.itemCode)&&original.itemCode.toUpperCase()!==rule.code)||(original.catalogItemId&&bound?.code.toUpperCase()!==rule.code))return problem('اتصال مصوب کالا با کد یکتا و فعال تطبیق ندارد.');
   const approval={lineId:original.id,code:matches[0].code,source};approvals.push(approval);return {...original,catalogItemId:matches[0].id,itemCode:matches[0].code,sourceApproval:approval};
  }
  if(!blankCode(original.itemCode)||(original.catalogItemId&&(!rule.legacyCode||bound?.code.toUpperCase()!==rule.legacyCode)))return problem('اتصال این ردیف به ماژول با کد ثبت‌شده مغایرت دارد.');
  // A real module has a count unit. Use its existing identity only as the
  // parser's unit context, never as an inventory catalog item or stock row.
  const amount=safeBomAmount({...original,catalogItemId:rule.key,unit:original.unit||'عدد'},[{id:rule.key,baseUnit:'عدد'}]),entity=byKey.get(rule.key),parent='stapler:'+rule.section;
  if(!amount.valid||!Number.isSafeInteger(amount.amount)||amount.amount<=0||!entity||entity.kind!=='module'||entity.unit!=='عدد'||entity.stock_status!=='linked'||!flow.edges.some(e=>e.parent_key===parent&&e.component_key===rule.key&&Number(e.quantity)===amount.amount))return problem('ورودی ماژول، تعداد یا مسیر ساخت آن با مرجع ابلاغ‌شده تطبیق ندارد.');
  references.push({lineId:original.id,entityKey:rule.key,quantity:amount.amount,source});return {...original,moduleReference:rule.key};
 });
 for(const ref of references){
  const factors=new Map();
  function visit(key,multiplier,path){
   if(path.has(key))throw Error('چرخه در مرجع ساخت ماژول وجود دارد.');const entity=byKey.get(key);
   if(!entity||entity.family!=='stapler'||entity.kind!=='module'||entity.stock_status!=='linked'||!Number.isSafeInteger(multiplier)||multiplier<=0)throw Error('مرجع ساخت ماژول ناقص است.');
   factors.set(normalize(entity.name),(factors.get(normalize(entity.name))||0)+multiplier);
   const children=flow.edges.filter(e=>e.parent_key===key);if(!children.length)throw Error('مرجع ماژول ورودی ساخت ندارد.');
   for(const edge of children){const child=byKey.get(edge.component_key);if(!child||!Number.isFinite(Number(edge.quantity))||Number(edge.quantity)<=0)throw Error('ضریب ورودی ماژول معتبر نیست.');if(child.kind==='module')visit(child.entity_key,multiplier*Number(edge.quantity),new Set([...path,key]));}
  }
  try{visit(ref.entityKey,ref.quantity,new Set());for(const [stage,factor]of factors)multipliers.set(stage,(multipliers.get(stage)||0)+factor);}catch(error){issues.push({lineId:ref.lineId,itemName:byKey.get(ref.entityKey)?.name||'',reason:error.message});}
 }
 return {lines:output.map(line=>({...line,stageMultiplier:multipliers.get(normalize(line.section))||1})),references,approvals,issues};
}
