const retiredAuthenticityCodes = new Set(['EL001', 'EL002', 'EL003', 'EL004', 'EL005', 'EL006', 'EL007', 'EL008']);
const regularLabelCodes = new Set(['EL009', 'EL012', 'EL022']);
const authenticityName = /^(?:[CJM]\s*)?(?:لیبل|برچسب) اصالت(?: کالا| استپلر(?: سی)?| کلیپس(?: مدیوم| لارج| ایکس لارج)?| مدیوم| لارج| ایکس لارج| سایز (?:5|10|12) (?:سینگل|دوقلو)| 10001| 03001| انتخابی 10001 \/ 03001)?$|^authenticity label$/i;

// A production BOM requirement is distinct from a printed label or an inventory item.
function normalizeName(value) {
  return String(value || '').normalize('NFKC').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) & 15))
    .replace(/[\s\u200c]+/g, ' ').trim();
}

export function isAuthenticityBomLine(line) {
  const normalizeCode = code => String(code || '').trim().toUpperCase();
  const catalogCode = normalizeCode(line.catalogCode);
  const catalogItemId = normalizeCode(line.catalogItemId);
  const knownCatalogCode = catalogItemId.startsWith('CAT-AO-') ? catalogItemId.slice(7) : '';
  const code = catalogCode || knownCatalogCode || normalizeCode(line.itemCode);
  if (retiredAuthenticityCodes.has(code)) return true;
  if (regularLabelCodes.has(code)) return false;
  return [line.itemName, line.catalogName].some(name => authenticityName.test(normalizeName(name)));
}

export const retiredAuthenticityBomMessage = 'برچسب اصالت از BOMهای تولید جدید برداشته شده است.';
