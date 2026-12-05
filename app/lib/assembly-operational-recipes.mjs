import {resolveApprovedAssemblyIdentity} from './assembly-source-approvals.mjs';

// The installed graph still owns entity identities and physical stock. Only the
// direct inputs of ordinary, reviewed stages can acquire a different recipe.
const ordinaryStages = new Map([
  ['trocar:کانولا شیرخورده سایز 5',['trocar:شیر','trocar:کانولا سایز 5']],
  ['trocar:پیش تولید کانولا سایز 5',['trocar:کانولا شیرخورده سایز 5','trocar:مغزی']],
  ['trocar:کانولا شیرخورده سایز 10',['trocar:شیر','trocar:کانولا سایز 10']],
  ['trocar:پیش تولید کانولا سایز 10',['trocar:کانولا شیرخورده سایز 10','trocar:مغزی']],
  ['trocar:کانولا شیرخورده سایز 12',['trocar:شیر','trocar:کانولا سایز 12']],
  ['trocar:پیش تولید کانولا سایز 12',['trocar:کانولا شیرخورده سایز 12','trocar:مغزی']],
]);
const latestSql = 'SELECT id, revision_no, recipes_json FROM assembly_flow_recipe_revisions WHERE flow_version_id=? ORDER BY revision_no DESC LIMIT 1';
const fail = (message, status = 422) => { throw Object.assign(Error(message), {status}); };
const guard = (db, expression, ...values) => db.prepare(`SELECT CASE WHEN ${expression} THEN 1 ELSE json('ASSEMBLY_RECIPE_CONFLICT') END`).bind(...values);
const conflict = 'نسخهٔ دستور مصرف تغییر کرده است. ساختار را دوباره بررسی کنید.';

export const operationalRecipeStageIsSupported = key => ordinaryStages.has(key);

export async function readOperationalRecipeState(db, flowVersionId, pinnedRevisionId) {
  const schemaReady = Boolean(await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='assembly_flow_recipe_revisions'").first());
  const base = {flowVersionId, revisionId:'', revisionNo:0, schemaReady, overrides:{}};
  if (pinnedRevisionId === '' || !flowVersionId) return base;
  if (!schemaReady && pinnedRevisionId) fail('نسخهٔ ثبت‌شدهٔ دستور مصرف پیدا نشد.', 409);
  if (!schemaReady) return base;
  const row = pinnedRevisionId
    ? await db.prepare('SELECT id,revision_no,recipes_json FROM assembly_flow_recipe_revisions WHERE flow_version_id=? AND id=?').bind(flowVersionId,pinnedRevisionId).first()
    : await db.prepare(latestSql).bind(flowVersionId).first();
  if (!row && pinnedRevisionId) fail('نسخهٔ ثبت‌شدهٔ دستور مصرف پیدا نشد.', 409);
  if (!row) return base;
  return {...base, revisionId:row.id, revisionNo:row.revision_no, overrides:JSON.parse(row.recipes_json)};
}

export function operationalRecipeHeadGuard(db, state) {
  return guard(db, `COALESCE((SELECT id FROM (${latestSql})), '')=?`, state.flowVersionId, state.revisionId);
}

const rawMatchesCatalog = (entity, catalog) => {
  const matches = catalog.filter(row => row.code.toUpperCase() === entity.catalog_code.toUpperCase());
  return Boolean(entity.catalog_id && entity.catalog_code && entity.unit === 'عدد' && entity.stock_status === 'linked' &&
    matches.length === 1 && matches[0].id === entity.catalog_id && matches[0].code === entity.catalog_code && matches[0].base_unit === entity.unit);
};

async function graphState(db, flowVersionId) {
  const [entities, edges, catalog] = await Promise.all([
    db.prepare('SELECT * FROM assembly_flow_entities WHERE version_id=?').bind(flowVersionId).all(),
    db.prepare('SELECT parent_key,component_key,quantity,source_row FROM assembly_flow_inputs WHERE version_id=? ORDER BY component_key').bind(flowVersionId).all(),
    db.prepare('SELECT id,code,base_unit FROM inventory_catalog WHERE is_active=1').all(),
  ]);
  const byKey = new Map(entities.results.map(entity => [entity.entity_key,entity]));
  const byParent = new Map();
  for (const edge of edges.results) {
    const inputs = byParent.get(edge.parent_key) || [];
    inputs.push({componentKey:edge.component_key, quantity:edge.quantity, sourceRow:edge.source_row});
    byParent.set(edge.parent_key,inputs);
  }
  return {byKey,byParent,catalog:catalog.results};
}

function inputIsLinked(entity, parent, catalog) {
  if (entity?.family !== parent.family || entity.unit !== 'عدد' || entity.stock_status !== 'linked') return false;
  if (entity.kind === 'module') return true;
  if (entity.kind !== 'raw' || !rawMatchesCatalog(entity,catalog)) return false;
  const resolved = resolveApprovedAssemblyIdentity(entity,catalog,{parentKey:parent.entity_key});
  return !resolved.identityApproval && !resolved.unitApproval && resolved.stock_status === 'linked' &&
    resolved.catalog_id === entity.catalog_id && resolved.unit === entity.unit;
}

export async function readOperationalRecipeEditor(db, flowVersionId, routeKeys) {
  const state = await readOperationalRecipeState(db,flowVersionId);
  if (!state.schemaReady || !flowVersionId) return {...state,editableStageKeys:[],lockedStageReasons:{}};
  const {byKey,byParent,catalog} = await graphState(db,flowVersionId);
  const editableStageKeys = [...ordinaryStages.keys()].filter(key => {
    const parent=byKey.get(key), inputs=byParent.get(key);
    return routeKeys.includes(key) && parent?.kind === 'module' && parent.unit === 'عدد' && parent.stock_status === 'linked' &&
      inputs?.length === ordinaryStages.get(key).length && inputs.every(input => input.quantity === 1 &&
        ordinaryStages.get(key).includes(input.componentKey) && inputIsLinked(byKey.get(input.componentKey),parent,catalog));
  });
  const lockedStageReasons = Object.fromEntries(routeKeys.filter(key=>!editableStageKeys.includes(key)).map(key=>[key,
    ordinaryStages.has(key)?'شناسنامه، واحد یا اجزای فعلیِ این مرحله با مسیر تأییدشده تطبیق ندارد.':
      'این مرحله فعلاً از تعریف مصوب یا قاعدهٔ اختصاصی مصرف استفاده می‌کند.']));
  return {...state,editableStageKeys,lockedStageReasons};
}

function rejectCycles(byParent, overrides) {
  const active = new Set(), done = new Set();
  function visit(key) {
    if (active.has(key)) fail('جابه‌جایی، چرخهٔ مصرف ایجاد می‌کند.');
    if (done.has(key)) return;
    active.add(key);
    for (const {componentKey} of overrides[key] ?? byParent.get(key) ?? []) visit(componentKey);
    active.delete(key);
    done.add(key);
  }
  for (const key of byParent.keys()) visit(key);
}

export async function saveOperationalRecipes(db,user,payload,flowVersionId,routeKeys) {
  const state = await readOperationalRecipeEditor(db,flowVersionId,routeKeys);
  if (!state.schemaReady) fail('ساختار نسخه‌دار دستور مصرف هنوز نصب نشده است.',503);
  if (payload?.flowVersionId !== flowVersionId || payload.baseRevisionId !== state.revisionId) fail(conflict,409);
  const reason = typeof payload.reason === 'string' ? payload.reason.trim() : '';
  if (reason.length < 5 || reason.length > 1000) fail('علت تغییر را بین ۵ تا ۱۰۰۰ نویسه وارد کنید.');
  if (!Array.isArray(payload.changes) || !payload.changes.length || payload.changes.length > state.editableStageKeys.length)
    fail('یک یا چند مرحلهٔ قابل ویرایش را انتخاب کنید.');
  const {byKey,byParent,catalog} = await graphState(db,flowVersionId);
  const overrides = {...state.overrides};
  const revised = new Set(), catalogFences = new Map();
  for (const change of payload.changes) {
    const parentKey = change?.parentKey;
    if (!state.editableStageKeys.includes(parentKey) || revised.has(parentKey)) fail('تغییر این مرحله یا تغییر تکراری مجاز نیست.');
    const parent = byKey.get(parentKey), keys = new Set();
    const inputs = change.inputs;
    if (!Array.isArray(inputs) || !inputs.length || inputs.length > 100) fail('دستور مصرف باید حداقل یک ورودی معتبر داشته باشد.');
    overrides[parentKey] = inputs.map(input => {
      const entity = byKey.get(input?.componentKey);
      if (!inputIsLinked(entity,parent,catalog) || entity.entity_key === parentKey ||
          !Number.isSafeInteger(input.quantity) || input.quantity <= 0 || input.quantity > 1e6)
        fail('هویت یا مقدار قطعه با مسیر مصوب و واحد شمارشی سازگار نیست.');
      // Stock aliases must not consume the same physical catalog item twice.
      const key = entity.kind === 'raw' ? `raw:${entity.catalog_id}` : entity.entity_key;
      if (keys.has(key)) fail('یک قطعهٔ یکسان نمی‌تواند دوبار در دستور مصرف باشد.');
      keys.add(key);
      if (entity.kind === 'raw') catalogFences.set(entity.catalog_id,entity);
      return {componentKey:entity.entity_key,quantity:input.quantity};
    });
    revised.add(parentKey);
  }
  rejectCycles(byParent,overrides);
  const id = 'AFR-'+crypto.randomUUID();
  try {
    await db.batch([
      operationalRecipeHeadGuard(db,state),
      ...[...catalogFences.values()].map(entity => guard(db,
        "EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND base_unit=? AND is_active=1) AND (SELECT COUNT(*) FROM inventory_catalog WHERE upper(code)=upper(?) AND is_active=1)=1",
        entity.catalog_id,entity.catalog_code,entity.unit,entity.catalog_code)),
      db.prepare('INSERT INTO assembly_flow_recipe_revisions(id,flow_version_id,revision_no,previous_id,recipes_json,reason,actor_id,actor_name) VALUES(?,?,?,?,?,?,?,?)')
        .bind(id,flowVersionId,state.revisionNo+1,state.revisionId,JSON.stringify(overrides),reason,user.id,user.displayName),
      db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'production','publish_operational_recipe','assembly_flow_recipe_revision',?,?,?,?,?,?)")
        .bind(crypto.randomUUID(),id,reason,JSON.stringify({revisionId:state.revisionId}),JSON.stringify({revisionId:id,stages:[...revised]}),user.id,user.displayName),
    ]);
  } catch (error) {
    if (/ASSEMBLY_RECIPE_CONFLICT|malformed JSON|UNIQUE constraint failed: assembly_flow_recipe_revisions/i.test(error?.message||'')) fail(conflict,409);
    throw error;
  }
  return readOperationalRecipeEditor(db,flowVersionId,routeKeys);
}

/** Resolve a saved recipe to existing physical graph identities, never to client names. */
export async function overlayOperationalRecipeInputs(db,state,parentKey,baseInputs) {
  const override = state?.overrides?.[parentKey];
  if (!override) return baseInputs;
  const {byKey,catalog} = await graphState(db,state.flowVersionId);
  const parent = byKey.get(parentKey);
  if (!parent || !operationalRecipeStageIsSupported(parentKey)) fail('مسیر ذخیره‌شده برای مصرف عملیاتی مجاز نیست.',409);
  return override.map(({componentKey,quantity}) => {
    const entity = byKey.get(componentKey);
    if (!inputIsLinked(entity,parent,catalog)) fail('هویت یا واحد یکی از ورودی‌های نسخهٔ ثبت‌شده تغییر کرده است.',409);
    return {...entity,quantity,source_row:baseInputs.find(input => input.entity_key === componentKey)?.source_row??0};
  });
}
