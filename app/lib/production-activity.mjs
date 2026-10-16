import {normalizeModuleText} from './module-context.mjs';
export const productionSupervisorAccount = user => ['usr-azizi','usr-yazdan'].includes(user?.id);
// An activity identity is deliberately never a Product Master / stock identity.
export function sharedTrocarName(value) {
 const name=normalizeModuleText(value);
 if(!/تروکار/.test(name)||/اپتیک|optic/i.test(name))return '';
 const size=/(?:^|\D)(5|10|12)(?:\D|$)/.exec(name)?.[1];
 return size?`تروکار ${size}`:'';
}
export const isSharedTrocar = name => sharedTrocarName(name)===normalizeModuleText(name);
export function activityProducts(products) {
 const groups=[...new Set(products.filter(p=>p.isActive).map(p=>sharedTrocarName(p.name)).filter(Boolean))];
 return [...groups.map(name=>({id:`activity:${name}`,name,shared:true})),...products.filter(p=>p.isActive).map(p=>({...p,shared:false}))];
}
export function leakDefectReasons(moduleName, reasons=[]) {
 return normalizeModuleText(moduleName)==='تست نشتی'?['نشتی کانولا','نشتی اولتراسونیک',...reasons.filter(r=>!['نشتی کانولا','نشتی اولتراسونیک'].includes(r))]:reasons;
}

export function requestStockLabel(item) {
 const name=String(item.itemName||'');
 return /پین پلی.?کربنات/.test(name)?`${name} — پین PC`: /شفت پلی.?کربنات/.test(name)?`${name} — شفت PC`:name;
}
