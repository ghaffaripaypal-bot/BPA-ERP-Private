import {readFile,readdir} from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import {SqliteBinding} from '../../deployment/node-host/sqlite.mjs';
import {permissionAllows} from '../../app/lib/access-policy.mjs';
import {isProductionManager} from '../../app/lib/system-access.mjs';
import {factoryManagerScope,qcRoleTitle,systemOwnerScope} from '../../app/lib/jk4-access-names.mjs';
import {qcCatalogChecklistScope} from '../../app/lib/qc-catalog-checklists.mjs';
import sources from '../../app/data/qc-source-templates.json' with {type:'json'};

const root = new URL('../../',import.meta.url);
const catalogId = code=>`QC-CATALOG-${code.toUpperCase()}`;
const permissions = (viewId,canRecord=0,canEdit=0,canApprove=0)=>({viewId,canView:1,canRecord,canEdit,canApprove});

async function loadRouteModule(relative,mocks){
  const url = new URL(relative,root);
  const source = await readFile(url,'utf8');
  const imports = ts.preProcessFile(source).importedFiles.map(file=>file.fileName);
  const modules = new Map(await Promise.all(imports.map(async key=>[
    key,Object.hasOwn(mocks,key)?mocks[key]:await import(new URL(key,url)),
  ])));
  const compiledModule = {exports:{}};
  const {outputText} = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}});
  vm.runInNewContext(outputText,{
    module:compiledModule,exports:compiledModule.exports,require:key=>modules.get(key),crypto,TextEncoder,Uint8Array,
    Request,Response,Headers,URL,Date,Error,console:{error(){}},
  },{filename:relative});
  return compiledModule.exports;
}

export async function makeQcCatalogChecklistFixture({missingCode='',ambiguousCode=''}={}){
  const d1 = new SqliteBinding(':memory:');
  const db = d1.database;
  try {
    const drizzle = new URL('drizzle/',root);
    for(const file of (await readdir(drizzle)).filter(file=>/^\d{4}_.+\.sql$/.test(file)).sort())
      db.exec(await readFile(new URL(file,drizzle),'utf8'));
    const addCatalog = db.prepare('INSERT INTO inventory_catalog(id,code,name) VALUES (?,?,?)');
    for(const code of [...qcCatalogChecklistScope.map(row=>row.code),'ET035','ET043','ET036','ES060']) {
      if(code===missingCode) continue;
      addCatalog.run(catalogId(code),code==='EC010'?code.toLowerCase():code,`قطعه آزمایشی ${code}`);
      if(code===ambiguousCode) addCatalog.run(catalogId(code)+'-DUP',code.toLowerCase(),`قطعه تکراری ${code}`);
    }

    db.exec(`INSERT INTO warehouses(id,code,name) VALUES ('QC-CATALOG-W','WH-QC-CATALOG','انبار آزمایشی');
      INSERT INTO inventory_catalog(id,code,name) VALUES ('QC-SUPPLIER-PART','QC-TEST-SUPPLIER-PART','کالای دیگر آزمایشی');
      INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,supplier,current_qty)
        VALUES ('QC-SUPPLIER-STOCK','QC-CATALOG-W','QC-SUPPLIER-PART','کالای دیگر آزمایشی','تأمین‌کننده آزمایشی',15);
      INSERT INTO personnel(id,personnel_no,full_name,job_title) VALUES ('QC-CATALOG-OP','QC-CATALOG-OP','اپراتور آزمایشی','تزریق');
      INSERT INTO master_definitions(id,category,code,name)
        VALUES ('QC-CATALOG-M','machine','QC-MACHINE','دستگاه آزمایشی'),
        ('QC-CATALOG-D','mold','QC-MOLD','قالب آزمایشی'),('QC-CATALOG-R','material','QC-MATERIAL','مواد آزمایشی');`);
    const oldTemplate=(id,code,stage,sourceType,source,sourceKey='')=>{
      const layout = {source:source.source,...(sourceKey?{sourceKey}:{})};
      db.prepare(`INSERT INTO qc_templates(id,name,stage,source_type,catalog_item_id,layout_json,product_pattern) VALUES(?,?,?,?,?,?,?)`)
        .run(id,code,stage,sourceType,sourceKey?'':catalogId(code),JSON.stringify(layout),`قطعه آزمایشی ${code}`);
      for(const [index,item] of source.parameters.entries())
        db.prepare(`INSERT INTO qc_template_items(id,template_id,sort_order,criterion,specification,result_type,min_value,max_value,unit)
          VALUES(?,?,?,?,?,?,?,?,?)`).run(id+':'+index,id,index,item.criterion,item.specification,item.resultType,item.minValue,item.maxValue,item.unit);
      db.prepare(`INSERT INTO qc_template_versions(template_id,source_reference,approved_by_user_id) VALUES(?,?, 'TEST-OWNER')`)
        .run(id,'مرجع آزمایشی قبلی');
      db.prepare(`UPDATE qc_templates SET governance_status='Official Controlled Current',erp_ready=1 WHERE id=?`).run(id);
    };
    for(const code of ['ES029','EHL002','ET049','EC015']){
      if(code!==missingCode) oldTemplate('PRIOR-'+code,code,'incoming','',sources.find(row=>row.entityCode===code));
    }
    if(missingCode!=='ES016')oldTemplate('PRIOR-ES016','ES016','injection','injection',sources.find(row=>row.entityCode==='ES016'));
    const priorShaft = sources.find(row=>row.entityCode==='ET004');
    oldTemplate('PRIOR-ET004','ET004','incoming','imported',{...priorShaft,parameters:priorShaft.parameters.slice(1)},'7ea4f60a95d367208190');
    db.exec(`INSERT INTO qc_inspections(id,inspection_no,template_id,template_name,stage,product_name,lot_number,invoice_no,received_qty,sample_size,accepted_qty,result,inspected_by_user_id,inspected_by_name)
      VALUES('QC-CATALOG-OLD','QC-OLD-ET004','PRIOR-ET004','قالب قدیمی شفت','incoming','شفت آزمایشی','OLD-LOT','0009-OLD',20,2,2,'pass','TEST-QC','بازرس آزمایشی');
      INSERT INTO qc_inspection_results(id,inspection_id,template_item_id,criterion,specification,status)
        VALUES('QC-CATALOG-OLD-R','QC-CATALOG-OLD','PRIOR-ET004:0','شکل ظاهری','صاف‌بودن شفت','pass');`);

    const roles={
      owner:{roleTitle:'ممیز جامع سامانه',permissions:[permissions('qc-inspections',1,1,1),permissions('admin'),permissions(systemOwnerScope),permissions(factoryManagerScope)]},
      inspector:{roleTitle:qcRoleTitle,permissions:[permissions('qc-inspections',1)]},
      reader:{roleTitle:'مسئول فنی',permissions:[permissions('qc-inspections')]},
      qaApprover:{roleTitle:'سرپرست QC',permissions:[permissions('qc-inspections',1,1,1)]},
    };
    let user;
    const setUser=role=>{
      user={id:'QC-FIXTURE-'+role,displayName:'کاربر آزمایشی '+role,accessResolved:true,...roles[role]};
      return user;
    };
    setUser('owner');
    const auth={
      requireSessionUser:async()=>user,hasRolePermission:async(actor,view,action)=>permissionAllows(actor,view,action),
      requireRolePermission:async(actor,view,action)=>{if(!permissionAllows(actor,view,action))throw Error('ROLE_PERMISSION_DENIED');},
      isProductionManager,
    };
    const definitions = await loadRouteModule('db/qc-definitions.ts',{'../app/data/qc-source-templates.json':sources});
    const route = await loadRouteModule('app/api/qc-inspections/route.ts',{
      '../../../db/runtime-schema':{getRuntimeD1:()=>d1},'../../../db/auth':auth,'../../../db/qc-definitions':definitions,
    });
    return {...route,db,catalogId,setUser,close:()=>d1.close()};
  } catch(error) {
    d1.close();
    throw error;
  }
}
