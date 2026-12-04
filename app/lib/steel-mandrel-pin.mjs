export const steelMandrelFlow = 'ASM-FLOW-099199d24a8bb421720fde851be441a9f7601878ef387347ae16beb046ca6e72';
const rows = new Map([
  ['trocar:ماندرن استیل سایز 5', 29],
  ['trocar:ماندرن استیل سایز 10', 101],
  ['trocar:ماندرن استیل سایز 12', 239],
]);
const steelKey = 'trocar:پین استیل';
const pcName = 'پین پلی کربنات';
const pcId = 'CAT-0109F158-2';
const invalidPin = () => Object.assign(Error('کد یا واحد پین پلی‌کربنات ET053 در مسیر ماندرن استیل نیازمند بررسی است.'), {status:409});

export function steelPinPartName(version, input) {
  return version === steelMandrelFlow && rows.get(input.parent_key) === input.source_row &&
    rows.has(input.parent_key) && input.component_key === steelKey && input.quantity === 2 ? pcName : input.name;
}

export function applySteelPinPolicy(version, parent, inputs, catalog, {restored, captureInputs, priorSpringCatalogIds}, marker) {
  if (marker && (marker.version !== version || marker.parent !== parent || marker.catalogId !== pcId))
    throw Object.assign(Error('مرجع پین ماندرن در سند قبلی تطابق ندارد.'), {status:409});
  if (version !== steelMandrelFlow || !rows.has(parent)) return;
  if (restored && !marker && !(captureInputs && priorSpringCatalogIds?.includes(pcId))) return;
  const old = inputs.filter(e => e.entity_key === steelKey);
  const item = catalog.filter(c => c.is_active && c.code.toUpperCase() === 'ET053');
  if (old.length !== 1 || old[0].source_row !== rows.get(parent) || old[0].quantity !== 2 ||
      old[0].kind !== 'raw' || old[0].catalog_id !== 'CAT-DF80AFC5-3' || old[0].catalog_code !== 'ET018' ||
      old[0].unit !== 'عدد' || item.length !== 1 || item[0].id !== pcId || item[0].base_unit !== 'عدد')
    throw invalidPin();
  Object.assign(old[0], {name:pcName,catalog_id:pcId,catalog_code:'ET053',identityApproval:{source:'پین پلی‌کربنات ماندرن استیل طبق تأیید مالک'}});
  return {version,parent,catalogId:pcId};
}

export async function resolveDirectSteelPin(db, version, definition, line, catalog) {
  const sourceRow = rows.get(definition.id);
  if (version !== steelMandrelFlow || !sourceRow || definition.family+':'+line.name !== steelKey) return null;
  const input = definition.inputs.find(part => part.name === line.name);
  if (input?.quantity !== 2 || input?.unit !== 'عدد' || input?.source?.file !== 'trocar.xlsx' ||
      input?.source?.sheet !== 'مواداولیه' || input?.source?.row !== sourceRow) throw invalidPin();
  const source = await db.prepare(`SELECT e.*, i.quantity, i.source_row FROM assembly_flow_inputs i
    JOIN assembly_flow_entities e ON e.version_id=i.version_id AND e.entity_key=i.component_key
    WHERE i.version_id=? AND i.parent_key=? AND e.entity_key=? AND e.family=? AND e.name=? AND e.stock_status='linked'`)
    .bind(version,definition.id,steelKey,definition.family,line.name).first();
  if (!source) throw invalidPin();
  applySteelPinPolicy(version,definition.id,[source],catalog,{});
  return {name:line.name,catalogId:source.catalog_id,code:source.catalog_code,unit:source.unit};
}

// A posted output offsets the raw identity established when that lot was made.
export function steelMandrelContents(contents, parent, marker) {
  if (!marker || !contents) return contents;
  if (!rows.has(parent) || marker.version !== steelMandrelFlow || marker.parent !== parent ||
      marker.catalogId !== pcId || contents.get('CAT-DF80AFC5-3') !== 2) return null;
  const result = new Map(contents);
  result.delete('CAT-DF80AFC5-3');
  result.set(pcId, (result.get(pcId) || 0) + 2);
  return result;
}
