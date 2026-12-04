import {postedAssemblyInputReversalFence} from './posted-assembly-input.mjs';

export const trocarSiliconeTwelve=Object.freeze({
 parentKey:'trocar:پرس کانولا سایز 12',
 componentKey:'trocar:سیلیکون کانولا',
 componentName:'سیلیکون کانولا',
 sourceRow:246,
 code:'ET034',
 catalogName:'سیلیکون سایز 10-12(ولو 1)',
 unit:'عدد',
 quantity:1,
 source:'ردیف ۲۴۶ مرجع پرس کانولا ۱۲ و ردیف سیلیکون LSR Valve 1 در BOM تروکار ۱۲',
 conflictMessage:'مشخصات برداشت سیلیکون ET034 با سند اولیه مطابقت ندارد.',
});

export function isTrocarSiliconeTwelveInput(input) {
 const rule=trocarSiliconeTwelve;
 return input.entity_key===rule.componentKey && input.family==='trocar' && input.kind==='raw'
  && input.name===rule.componentName && input.source_row===rule.sourceRow && input.quantity===rule.quantity
  && !input.catalog_id && !input.catalog_code && (!input.unit || input.unit===rule.unit);
}

export function trocarSiliconeTwelveCatalog(catalog) {
 const rule=trocarSiliconeTwelve;
 const matches=catalog.filter(item=>item.is_active && String(item.code).toUpperCase()===rule.code);
 const item=matches[0];
 return matches.length===1 && item.code===rule.code && item.name===rule.catalogName && item.base_unit===rule.unit ? item : null;
}

export function trocarSiliconeReversalFence(db,record,approval) {
 return postedAssemblyInputReversalFence(db,record,approval,trocarSiliconeTwelve);
}
