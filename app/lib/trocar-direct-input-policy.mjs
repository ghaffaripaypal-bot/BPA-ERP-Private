import {AssemblyModuleError} from './assembly-module-store.mjs';
import {resolveApprovedAssemblyIdentity} from './assembly-source-approvals.mjs';
import {trocarSiliconeTwelve, trocarSiliconeTwelveCatalog} from './trocar-silicone-policy.mjs';

const opticalUpper = {
  parents: [
    'trocar:پرس التراسونیک اپتیکال - ولو یک تکه',
    'trocar:پرس التراسونیک اپتیکال - ولو 4 تکه',
  ],
  componentName: 'التراسونیک بالا اپتیکال',
  code: 'ET045',
  catalogName: 'التراسونیک بالا سایز 12',
  unit: 'عدد',
  quantity: 1,
  productCode: 'BPO-12',
};

const approvedOpticalBom = `
 SELECT r.id FROM bom_revisions r JOIN products p ON p.id=r.product_id
 WHERE p.code=? AND p.name=? AND p.is_active=1 AND r.status='active'
 AND (SELECT COUNT(*) FROM bom_revisions WHERE product_id=p.id AND status='active')=1
 AND (SELECT COUNT(*) FROM bom_lines l WHERE l.bom_revision_id=r.id AND (upper(l.item_code)=? OR l.catalog_item_id=?))=1
 AND EXISTS(SELECT 1 FROM bom_lines l WHERE l.bom_revision_id=r.id AND l.item_code=? AND l.catalog_item_id=? AND l.unit=?
   AND CASE WHEN json_valid(trim(l.quantity)) THEN json_type(trim(l.quantity)) IN ('integer','real')
     AND CAST(l.quantity AS REAL)=? ELSE 0 END)`;

function opticalUpperCatalog(catalog) {
  const {code, catalogName, unit} = opticalUpper;
  const matches = catalog.filter(item => item.is_active === 1 && String(item.code).toUpperCase() === code);
  const item = matches[0];
  return matches.length === 1 && item.code === code && item.name === catalogName && item.base_unit === unit ? item : null;
}

const onePieceValve = {
  parent: 'trocar:پیش تولید ولو یک تکه',
  component: 'سیلیکون یک تکه',
  group: 'تروکار 12',
  optical: 'تروکار 12 اپتیک',
  legacyId: 'CAT-353BFB88-F',
  legacyCode: 'ET078',
  catalogCode: 'ET049',
  catalogName: 'سیلیکون یک تکه کامل مشکی سایز 10-12',
  sourceRow: 120,
};

function valveReferenceInput(definition, line) {
  const input = definition.inputs.find(part => part.name === line.name);
  return input?.source?.file === 'trocar.xlsx' && input.source.sheet === 'مواداولیه' &&
    input.source.row === onePieceValve.sourceRow ? input : null;
}

function directValveScope(definition, line, productName) {
  return definition.id === onePieceValve.parent && line.name === onePieceValve.component && !line.catalogItemId && !line.moduleId &&
    (productName === onePieceValve.group || productName === onePieceValve.optical);
}

export function directValveReceiptItems(frozen, definition, line, productName) {
  if (!frozen || !directValveScope(definition,line,productName) || !valveReferenceInput(definition,line)) return null;
  return new Set(frozen.receipt.allocations.filter(part => part.name === line.name).map(part => part.itemId));
}

const valveSource = `SELECT e.*, i.source_row, i.quantity FROM assembly_flow_entities e
 JOIN assembly_flow_versions v ON v.id=e.version_id
 LEFT JOIN assembly_flow_inputs i ON i.version_id=e.version_id AND i.component_key=e.entity_key AND i.parent_key=?
 WHERE e.version_id=? AND e.entity_key=? AND e.family='trocar' AND e.kind='raw' AND e.name=? AND e.stock_status='linked'`;
const activeOpticalValve = "SELECT id FROM products WHERE code='BPO-12' AND name=? AND is_active=1";

export async function planApprovedDirectValve(db, catalog, {definition, line, productName, version}) {
  if (!directValveScope(definition,line,productName)) return null;
  const referenceInput = valveReferenceInput(definition,line);
  const sourceArgs = [definition.id,version,definition.family+':'+line.name,line.name];
  const source = version ? await db.prepare(valveSource).bind(...sourceArgs).first() : null;
  const legacySource = source && (source.catalog_id === onePieceValve.legacyId || source.catalog_code === onePieceValve.legacyCode);
  if (!referenceInput && !legacySource) return null;

  const invalidValve = () => new AssemblyModuleError('نسخه یا ردیف مرجع، کد و واحد سیلیکون ولو یک‌تکه ET049 را بررسی کنید.',409,'MODULE_SOURCE_IDENTITY_REQUIRED');
  if (referenceInput?.quantity !== 1 || line.unit !== 'عدد' || !source?.catalog_id || !source.catalog_code ||
      source.unit !== 'عدد' || source.source_row !== onePieceValve.sourceRow || source.quantity !== 1) throw invalidValve();
  if (!legacySource) return null;
  if (source.catalog_id !== onePieceValve.legacyId || source.catalog_code !== onePieceValve.legacyCode) throw invalidValve();
  const master = resolveApprovedAssemblyIdentity(source,catalog,{parentKey:definition.id});
  const item = catalog.find(part => part.id === master.catalog_id);
  if (master.stock_status !== 'linked' || master.catalog_code !== onePieceValve.catalogCode || item?.name !== onePieceValve.catalogName) throw invalidValve();

  const statements = [db.prepare('SELECT CASE WHEN EXISTS(SELECT 1 FROM ('+valveSource+
    ") s WHERE s.catalog_id=? AND s.catalog_code=? AND s.unit='عدد' AND s.quantity=1 AND s.source_row=?) THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END")
    .bind(...sourceArgs,source.catalog_id,source.catalog_code,onePieceValve.sourceRow)];
  if (productName === onePieceValve.optical) {
    const product = await db.prepare(activeOpticalValve).bind(productName).first();
    if (!product) throw invalidValve();
    statements.push(db.prepare('SELECT CASE WHEN ('+activeOpticalValve+")=? THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END").bind(productName,product.id));
  }
  return {identity:{name:line.name,catalogId:item.id,code:item.code,unit:item.base_unit},statements};
}

// Fallback only for unlinked direct-module lines. Explicit catalog choices and
// installed linked source rows are resolved by the caller before this policy.
export async function planApprovedTrocarDirectInput(db, catalog, {definition, line, productName}) {
  const silicone = definition.id === trocarSiliconeTwelve.parentKey && line.name === trocarSiliconeTwelve.componentName;
  const optical = opticalUpper.parents.includes(definition.id) && line.name === opticalUpper.componentName;
  if (!silicone && !optical) return null;

  const rule = silicone ? trocarSiliconeTwelve : opticalUpper;
  const item = silicone ? trocarSiliconeTwelveCatalog(catalog) : opticalUpperCatalog(catalog);
  const coefficient = definition.inputs.find(input => input.name === line.name)?.quantity;
  if (!item || line.unit !== rule.unit || coefficient !== rule.quantity) {
    throw new AssemblyModuleError('هویت، واحد یا ضریب جزء «'+line.name+'» با کد '+rule.code+' را در تعریف ماژول بررسی کنید.',409,'MODULE_SOURCE_IDENTITY_REQUIRED');
  }

  const statements = [];
  if (optical) {
    const bindings = [rule.productCode, productName, rule.code, item.id, rule.code, item.id, rule.unit, rule.quantity];
    const revision = await db.prepare(approvedOpticalBom).bind(...bindings).first();
    if (!revision) {
      throw new AssemblyModuleError('کد '+rule.code+'، تعداد و واحد آن را در BOM فعال تروکار اپتیکال بررسی کنید.',409,'MODULE_SOURCE_IDENTITY_REQUIRED');
    }
    statements.push(db.prepare("SELECT CASE WHEN ("+approvedOpticalBom+")=? THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END")
      .bind(...bindings, revision.id));
  }
  const identity = {name:line.name,catalogId:item.id,code:item.code,unit:item.base_unit};
  return {identity,statements};
}
