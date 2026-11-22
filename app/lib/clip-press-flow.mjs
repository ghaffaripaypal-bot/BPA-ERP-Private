// The approved clip definitions insert a press between the original same-size
// assembly and glue stages. Keep the original imported recipe immutable.
const sizes = new Map([
 ['هموکلیپس Large','لارج'], ['هموکلیپس Medium','مدیوم'], ['هموکلیپس XLarge','ایکس لارج'],
]);

export function clipPressContract(productName,entities,edges){
 const size=sizes.get(productName);
 if(!size)return null;
 const assembly=entities.find(e=>e.entity_key==='clips:ماژول مونتاژ '+size);
 const glue=entities.find(e=>e.entity_key==='clips:ماژول چسب '+size);
 if(![assembly,glue].every(e=>e?.family==='clips'&&e.kind==='module'&&e.unit==='عدد'&&e.stock_status==='linked'))return null;
 if(!edges.some(i=>i.parent_key===glue.entity_key&&i.component_key===assembly.entity_key&&i.quantity===1))return null;
 const name='ماژول پرس '+size;
 const press={version_id:assembly.version_id,entity_key:'clips:'+name,name,family:'clips',kind:'module',unit:'عدد',catalog_id:'',catalog_code:'',stock_status:'linked'};
 return {assembly,glue,press};
}

export function installClipPress(db,press){
 const args=[press.version_id,press.entity_key,press.name];
 return [
  db.prepare(`INSERT INTO assembly_flow_entities(version_id,entity_key,name,family,kind,unit,catalog_id,catalog_code,stock_status)
   VALUES(?,?,?,'clips','module','عدد','','','linked') ON CONFLICT(version_id,entity_key) DO NOTHING`).bind(...args),
  db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM assembly_flow_entities WHERE version_id=? AND entity_key=? AND name=?
   AND family='clips' AND kind='module' AND unit='عدد' AND catalog_id='' AND catalog_code='' AND stock_status='linked')
   THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END`).bind(...args),
 ];
}
