import {qcPartStageVersionsSql} from './qc-workspace.mjs';
import sourceTemplates from '../data/qc-source-templates.json' with {type:'json'};

export const installQcCatalogChecklistsAction = 'install-catalog-checklists';
const workbookReference = 'کارت ۷ · تطبیق اقلام کنترل کیفیت · شیت شناسنامه‌دار غایب در فرم · تصمیم مالک دربارهٔ چک‌لیست ساده';
const simpleCriterion = {
  category:'',criterion:'نتیجه بازرسی',specification:'نتیجهٔ ثبت‌شدهٔ بازرس: قبول یا مردود',
  resultType:'pass_fail',unit:'',methodTool:'',
};
const simpleImportedCodes = [
  'ET034','ET038','ET058','ET057','ET054','EC017','EC014','EC013','EC016','EJ020','EJ002','EC011','EJ004','EJ005',
  'EJ006','EP002','EC018','EO1557','ES-B031','EC012','EO864','PA-BF-23','PA-BF-18','EHL001','EO863','ET056','ES031','ET055',
];
const simpleInjectionCodes = [
  'ET008','ET009','ET031','ET050','ETC001','EJ015','EJ014','EJ013','ETC004','EOT001','EOT002','EOT003','EJ001','EJ009',
  'EJ008','EJ007','EJ010','EJ011','EJ012','EJ003','ETC005','ETC003','ETC002','EJ023','EJ021','EJ022','ET052','ET051',
];
const movedCodes = new Set(['EC010','ES029','EHL002','EC015','ET049']);
const detailedCodes = new Set(['ET004','ET011','ET027','ES010','ES016', ...movedCodes]);
const simple = (codes, stage) => codes.map(code=>({
  code,stage,label:'',reference:workbookReference,items:[simpleCriterion],layout:{catalogChecklist:'simple'},priorStage:'',
}));
const detailed = sourceTemplates.filter(source=>detailedCodes.has(source.entityCode)&&['imported','injection'].includes(source.stage))
  .map(source=>{
    const refs = [source.source, ...(source.mergedSources || [])];
    return {
      code:source.entityCode,stage:source.stage,label:source.label,items:source.parameters,
      layout:{catalogChecklist:'source',source:source.source,mergedSources:source.mergedSources,sampleMode:source.sampleMode,scrapFields:source.scrapFields},
      reference:refs.map(ref=>`${ref.archive} / ${ref.file} / ${ref.sheet} / SHA256 ${ref.sha256}`).join(' + '),
      priorStage:movedCodes.has(source.entityCode)?'incoming':'',
    };
  });

export const qcCatalogChecklistScope = [
  ...simple(simpleImportedCodes,'imported'), ...simple(simpleInjectionCodes,'injection'), ...detailed,
];

export function qcCatalogChecklistInstallRecorded(d1) {
  return d1.prepare('SELECT 1 FROM qc_definition_requests WHERE action=? LIMIT 1').bind(installQcCatalogChecklistsAction).first();
}

// Inputs come only from the reviewed scope above. The existing definition
// transaction claims the request, adds versions and audits every transition.
export function qcCatalogChecklistInstallStatements(d1, user, requestId) {
  const scope = JSON.stringify(qcCatalogChecklistScope);
  const scopeSql = `SELECT value AS definition FROM json_each(?)`;
  const targetSql = `SELECT s.definition,c.id AS catalog_id,c.name AS catalog_name,json_extract(s.definition,'$.stage') AS form_stage,
    CASE json_extract(s.definition,'$.stage') WHEN 'imported' THEN 'incoming' ELSE 'injection' END AS db_stage
    FROM scope s JOIN inventory_catalog c ON c.is_active=1 AND UPPER(c.code)=json_extract(s.definition,'$.code')`;
  const sameGroup = alias => `${alias}.catalog_item_id=t.catalog_id AND ${alias}.stage=t.db_stage
    AND ((${alias}.source_type='imported')=(t.form_stage='imported'))`;
  const official = alias => `${alias}.governance_status='Official Controlled Current' AND ${alias}.erp_ready=1
    AND COALESCE(json_extract(${alias}.layout_json,'$.sourceKey'),'')=''`;
  const staged = `SELECT q.*, v.source_template_id AS predecessor,v.source_reference FROM qc_templates q
    JOIN qc_template_versions v ON v.template_id=q.id WHERE json_extract(q.layout_json,'$.catalogChecklistInstall')=?`;
  return [
    d1.prepare(`SELECT CASE WHEN NOT EXISTS (
      SELECT 1 FROM qc_definition_requests WHERE action=? AND request_id<>?
    ) THEN 1 ELSE json_extract('[]','$..QC_CATALOG_ALREADY_INSTALLED') END`).bind(installQcCatalogChecklistsAction,requestId),
    d1.prepare(`WITH scope AS (${scopeSql}) SELECT CASE WHEN COUNT(DISTINCT json_extract(definition,'$.code'))=? AND NOT EXISTS (
      SELECT 1 FROM scope s WHERE (SELECT COUNT(*) FROM inventory_catalog c
        WHERE c.is_active=1 AND UPPER(c.code)=json_extract(s.definition,'$.code'))<>1
    ) THEN 1 ELSE json_extract('[]','$..QC_CATALOG_IDENTITY_CHANGED') END FROM scope`).bind(scope,66),
    d1.prepare(`WITH scope AS (${scopeSql}), targets AS (${targetSql})
    INSERT INTO qc_templates(id,name,stage,product_pattern,module_pattern,source_type,catalog_item_id,layout_json,governance_status,erp_ready,created_by_user_id,created_by_name)
    SELECT 'QCT-CARD7-' || json_extract(t.definition,'$.code'),
      CASE WHEN json_extract(t.definition,'$.label')='' THEN 'بازرسی ساده · ' || t.catalog_name ELSE 'FR-QC-01 · ' || json_extract(t.definition,'$.label') END,
      t.db_stage,t.catalog_name,'*',t.form_stage,t.catalog_id,
      json_set(json_extract(t.definition,'$.layout'),'$.catalogChecklistInstall',?),'Candidate',0,?,?
    FROM targets t WHERE NOT EXISTS (
      SELECT 1 FROM qc_templates approved WHERE ${sameGroup('approved')} AND ${official('approved')}
    )`).bind(scope,requestId,user.id,user.displayName),
    d1.prepare(`WITH scope AS (${scopeSql})
    INSERT INTO qc_template_items(id,template_id,sort_order,category,criterion,specification,result_type,min_value,max_value,unit,method_tool,is_required)
    SELECT q.id || ':' || p.key,q.id,p.key,json_extract(p.value,'$.category'),json_extract(p.value,'$.criterion'),
      json_extract(p.value,'$.specification'),json_extract(p.value,'$.resultType'),json_extract(p.value,'$.minValue'),
      json_extract(p.value,'$.maxValue'),json_extract(p.value,'$.unit'),json_extract(p.value,'$.methodTool'),1
    FROM scope s JOIN qc_templates q ON q.id='QCT-CARD7-' || json_extract(s.definition,'$.code'),json_each(s.definition,'$.items') p
    WHERE json_extract(q.layout_json,'$.catalogChecklistInstall')=?`).bind(scope,requestId),
    d1.prepare(`WITH scope AS (${scopeSql})
    INSERT INTO qc_template_versions(template_id,source_template_id,source_reference,approved_by_user_id,approved_by_name,approved_at)
    SELECT q.id,COALESCE((
        SELECT CASE WHEN COUNT(*)=1 THEN MIN(old.id) END FROM qc_templates old
        WHERE old.catalog_item_id=q.catalog_item_id AND old.stage=json_extract(s.definition,'$.priorStage') AND old.source_type=''
          AND old.governance_status='Official Controlled Current' AND old.erp_ready=1 AND old.is_active=1
          AND json_extract(old.layout_json,'$.source.sha256')=json_extract(q.layout_json,'$.source.sha256')
          AND json_extract(old.layout_json,'$.source.sheet')=json_extract(q.layout_json,'$.source.sheet')
      ),''),json_extract(s.definition,'$.reference'),?,?,CURRENT_TIMESTAMP
    FROM scope s JOIN qc_templates q ON q.id='QCT-CARD7-' || json_extract(s.definition,'$.code')
    WHERE json_extract(q.layout_json,'$.catalogChecklistInstall')=?`).bind(scope,user.id,user.displayName,requestId),
    d1.prepare(`UPDATE qc_templates SET governance_status='Official Controlled Current',erp_ready=1
      WHERE json_extract(layout_json,'$.catalogChecklistInstall')=?`).bind(requestId),
    // Use the same exact selection/placement rules as the workspace. A
    // concurrent pause, competing version or changed group must roll back.
    d1.prepare(`WITH scope AS (${scopeSql}), targets AS (${targetSql}), placements AS (${qcPartStageVersionsSql({byCatalog:false})})
    SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM targets t WHERE
      (SELECT COUNT(*) FROM placements p WHERE p.catalog_item_id=t.catalog_id)>1 OR
      (SELECT CASE WHEN COUNT(*)=1 AND MAX(EXISTS(SELECT 1 FROM qc_template_items item WHERE item.template_id=q.id))=1 THEN 1 ELSE 0 END
        FROM qc_templates q WHERE ${sameGroup('q')} AND ${official('q')} AND q.is_active=1 AND (
          NOT EXISTS(SELECT 1 FROM placements p WHERE p.catalog_item_id=t.catalog_id) OR
          EXISTS(SELECT 1 FROM placements p WHERE p.catalog_item_id=t.catalog_id AND p.id=q.id)
        ))<>1
    ) THEN 1 ELSE json_extract('[]','$..QC_CATALOG_TEMPLATE_CHANGED') END`).bind(scope),
    d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
      SELECT 'AUD-' || t.id,'qc','approve_catalog_checklist','qc_definition',t.id,
        'تأیید قالب کنترل کیفیت · ' || t.name,json_object('sourceTemplateId',t.predecessor),
        json_object('catalogItemId',t.catalog_item_id,'formStage',t.source_type,'reference',t.source_reference,'criteriaCount',
          (SELECT COUNT(*) FROM qc_template_items WHERE template_id=t.id)),?,?
      FROM (${staged}) t`)
      .bind(user.id,user.displayName,requestId),
    d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
      SELECT 'AUD-' || t.id || '-PREVIOUS','qc','set_template_active','qc_definition',t.predecessor,
        'پایان ثبت تازه روی نسخهٔ ورودی پیشین',json_object('isActive',1),json_object('isActive',0,'successorId',t.id),?,?
      FROM (${staged}) t WHERE t.predecessor<>''`).bind(user.id,user.displayName,requestId),
    d1.prepare(`UPDATE qc_templates SET is_active=0 WHERE id IN (SELECT predecessor FROM (${staged}) WHERE predecessor<>'')`).bind(requestId),
  ];
}
