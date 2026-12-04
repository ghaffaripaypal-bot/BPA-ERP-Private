import source from '../../app/data/assembly-module-source.json' with {type:'json'};
import {importAssemblyFlow} from '../../app/lib/assembly-flow.mjs';
import {moduleFixFixture} from './operational-modules-api.mjs';

export const opticalProduct='تروکار اپتیکال';
export const commonCannulaStages=[
  'کانولا شیرخورده سایز 12',
  'پیش تولید کانولا سایز 12',
  'پرس کانولا سایز 12',
];
export const commonTenAndTwelveStages=['پیش تولید در کانولا','پیش تولید ولو یک تکه','پیش تولید ولو 4 تکه'];
export const commonTenTwelveProduct='تروکار 10 و 12';
export const commonOpticalTwelveProduct='تروکار 12 و اپتیکال';
export const unrelatedTwelveStage='ماندرن سایز 12';

export async function opticalCommonCannulaFixture({omitOpticalReference}={}){
  const fixture=await moduleFixFixture({synthetic:true});
  const {sql,d1}=fixture;
  try{
    sql.prepare(`INSERT INTO products(id,code,name,family,variant,is_active)
      VALUES('SYN-OPT','SYN-OPT',?,'تروکار','اپتیکال',1)`).run(opticalProduct);
    const parents=new Set([...commonCannulaStages,...commonTenAndTwelveStages,unrelatedTwelveStage]);
    const trocarSource=source.sources.find(item=>item.family==='trocar');
    const recipes=trocarSource.rows.flatMap(row=>{
      const parent=row.ParentItemCode.trim();
      const component=row.ComponentItemCode.trim();
      const optical=/^بسته بندی تروکار اپتیکال/.test(parent);
      if(!parents.has(parent)&&(!optical||!commonCannulaStages.includes(component)||omitOpticalReference===component))return [];
      return [{family:'trocar',parent,component,quantity:row.QtyPer,sourceRow:row.row}];
    });
    const moduleNames=new Set(recipes.map(row=>row.parent));
    const rawNames=[...new Set(recipes.map(row=>row.component))].filter(name=>!moduleNames.has(name));
    const codeMap={};
    const nailSourceCodes={'سیلیکون ناخنی':'ET035','سیلیکون کف':'ET038','هولدر کف سایز 10/12':'ET041'};
    rawNames.forEach((name,index)=>{
      const code=nailSourceCodes[name]||'SYN-CAN-'+index;
      codeMap['trocar:'+name]=code;
      sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES(?,?,?,'عدد',1)").run(code,code,name);
    });
    await importAssemblyFlow(d1,{
      cutoff:'1405/07/29',reason:'آزمون محلی مسیر مشترک کانولا',recipes,codeMap,
      rows:rawNames.map(name=>({family:'trocar',name,quantity:20})),
    },{id:'usr-milad-zamani',displayName:'آزمون محلی'});
    return fixture;
  }catch(error){
    sql.close();
    throw error;
  }
}
