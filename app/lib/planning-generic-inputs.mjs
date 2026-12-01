import {safeBomAmount} from './bom-amount.mjs';
import {traceableLot} from './factory-integrity.mjs';

const normalize=value=>String(value??'').normalize('NFKC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/‌/g,' ').replace(/\s+/g,' ').trim();
const emptyCode=value=>['','/','—','-'].includes(String(value||'').trim());
const weightInGrams=unit=>({'گرم':1,'کیلوگرم':1000})[normalize(unit)]||0;
const genericColor='رنگ و مستربچ';

export function isGenericPlanningColor(line){
 return !line.catalogItemId&&emptyCode(line.itemCode)&&
  [genericColor,genericColor+' (گرم)',genericColor+' )گرم('].includes(normalize(line.itemName));
}

export function isCatalogProductionColor(item){
 const name=normalize(item.name),category=normalize(item.category);
 if(['رنگ تزریق','مستربچ','پیگمنت'].includes(category))return true;
 if(/^مستر ?بچ (?!آنتی استاتیک|لیز کننده)/u.test(name))return true;
 return /^(?:رنگ (?:پودری|مستربچ|کلیپس|کارتریج)|پیگمنت|بیکمنت) /u.test(name)&&/^EM[0-9]{3}$/.test(item.code);
}

// P1-2 describes raw quantities. A recipe change must invalidate the lookup;
// side-rivet work in process retains its own stage and stock identity.
const pdfRevision='BOM-PDF-20261031-STP-60P-1';
const stapleInputs=[
 {row:'002',name:'پرچ',code:'ES018',quantity:4,
  edges:[['پرچ بغل','پین پرچ بغل',2,'ES018'],['پرچ نهایی هولدر و فک فلزی','پرچ بغل',1,''],['پرچ نهایی هولدر و فک فلزی','پین پرچ کارتریج',2,'ES018']]},
 {row:'011',name:'ادوات قفل فایر',code:'ES008',quantity:1,
  edges:[['پیش تولید تیغ','قفل',1,'ES008'],['پیش تولید تیغ','تیغ استپلر',1,'ES015']]},
];
export function planningStaplerSource(order,line,catalog,flow){
 if(order.bomRevisionId!==pdfRevision||line.catalogItemId||!emptyCode(line.itemCode))return line;
 const rule=stapleInputs.find(input=>line.id===pdfRevision+'-ROW-'+input.row);
 if(!rule)return line;
 const matches=catalog.filter(item=>item.code===rule.code&&item.baseUnit==='عدد');
 if(matches.length!==1||normalize(line.itemName)!==rule.name||normalize(line.section)!=='قطعه فلزی'||line.unit!=='عدد')return line;
 const code=matches[0];
 const quantity=safeBomAmount({...line,catalogItemId:code.id},catalog);
 const byKey=new Map(flow.entities.map(entity=>[entity.entity_key,entity]));
 if(!quantity.valid||quantity.amount!==rule.quantity||!rule.edges.every(([parent,child,qty,childCode])=>{
  const key='stapler:'+child,parentKey='stapler:'+parent,entity=byKey.get(key),stage=byKey.get(parentKey);
  const links=flow.edges.filter(edge=>edge.parent_key===parentKey&&edge.component_key===key);
  return stage?.family==='stapler'&&stage.kind==='module'&&stage.stock_status==='linked'
   &&entity?.family==='stapler'&&entity.stock_status==='linked'&&entity.unit==='عدد'&&links.length===1&&Number(links[0].quantity)===qty
   &&(childCode?entity.kind==='raw'&&entity.catalog_code===childCode&&catalog.some(item=>item.id===entity.catalog_id&&item.code===childCode&&item.baseUnit==='عدد'):entity.kind==='module');
 }))return line;
 return {...line,catalogItemId:code.id,itemCode:code.code};
}

export function applyPlanningColorPool({source,members,stocks,orphaned,allocations,remainingTarget,readyCount,issues}){
 const row={catalogItemId:'',itemCode:'',itemName:genericColor,unit:'گرم',required:0,rawRequired:0,allocated:0,stock:0,reserved:0,shortage:0,moduleOffset:0,physicalStockCeiling:0,lineIds:[]};
 for(const line of source){
  const amount=safeBomAmount({...line,catalogItemId:'color-weight'},[{id:'color-weight',baseUnit:'گرم'}]);
  if(!amount.valid||!weightInGrams(line.unit)){
   issues.push({lineId:line.id,itemName:line.itemName,reason:'مقدار یا واحد وزن رنگ و مستربچ معتبر نیست.'});
   continue;
  }
  row.required+=remainingTarget*line.stageMultiplier*amount.amount;
  row.lineIds.push(line.id);
 }
 if(!row.lineIds.length)return null;
 const byId=new Map(members.map(item=>[item.id,item])),byName=new Set(members.map(item=>normalize(item.name)));
 const taken=new Map(),lots=new Set();
 for(const allocation of allocations)taken.set(allocation.itemId,(taken.get(allocation.itemId)||0)+allocation.quantity);
 const orphan=orphaned.some(item=>byId.has(item.catalog_item_id)||(!item.catalog_item_id&&byName.has(normalize(item.item_name))));
 row.moduleOffset=remainingTarget?row.required*readyCount/remainingTarget:0;
 row.rawRequired=row.required-row.moduleOffset;
 row.stockUncertain=!members.length||orphan;
 for(const stock of stocks){
  if(stock.flow_kind&&stock.flow_kind!=='raw'||Number(stock.current_qty)===0)continue;
  const item=byId.get(stock.catalog_item_id);
  if(!item){if(!stock.catalog_item_id&&byName.has(normalize(stock.item_name)))row.stockUncertain=true;continue;}
  const factor=weightInGrams(stock.unit),qty=Number(stock.current_qty),lot=String(stock.lot_number||'').trim();
  if(!Number.isFinite(qty)||qty<0||!factor||!weightInGrams(item.baseUnit)){row.stockUncertain=true;continue;}
  if(lot){
   const key=JSON.stringify([stock.warehouse_id,item.id,lot,stock.supplier||'']);
   if(!traceableLot(lot)||lots.has(key))row.stockUncertain=true;
   lots.add(key);
  }
  row.stock+=qty*factor;
  row.reserved+=stock.reserved*factor;
  const free=Math.max(0,stock.available-(taken.get(stock.id)||0));
  const take=Math.min(free,Math.max(0,row.rawRequired-row.allocated)/factor);
  if(take>0){
   allocations.push({itemId:stock.id,warehouseId:stock.warehouse_id,catalogItemId:item.id,itemName:item.name,unit:stock.unit,quantity:take,kind:'raw',entityKey:'',available:free});
   row.allocated+=take*factor;
  }
 }
 if(row.stockUncertain)issues.push({lineId:row.lineIds[0],itemName:genericColor,reason:'شناسه، واحد، انبار یا Lot موجودی رنگ قطعی نیست؛ پوشش گروه نیازمند بررسی است.'});
 row.physicalStockCeiling=row.stock;
 row.shortage=Math.max(0,row.rawRequired-row.allocated);
 return row;
}
