export class BackupValidationError extends Error {}
const invalid = message => { throw new BackupValidationError(message); };
const quote = name => { if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) invalid('نام جدول یا ستون معتبر نیست.'); return `"${name}"`; };
const equalNames = (a, b) => a.length === b.length && [...a].sort().every((name, i) => name === [...b].sort()[i]);

function validateSnapshot(snapshot, allowed) {
  if (!snapshot || snapshot.system !== 'BPA ERP' || snapshot.format !== 'bpa-backup-v1' || !snapshot.data || Array.isArray(snapshot.data) || !Array.isArray(snapshot.tables)) invalid('فایل، پشتیبان کامل BPA ERP نیست.');
  if (!equalNames(snapshot.tables, allowed) || !equalNames(Object.keys(snapshot.data), allowed)) invalid('جدول‌های فایل با ساختار فعلی یکسان نیستند؛ فایل ناقص یا متعلق به ساختار دیگری است و باید ابتدا تبدیل و بررسی شود.');
  let count = 0;
  for (const table of allowed) {
    if (!Array.isArray(snapshot.data[table])) invalid(`داده جدول ${table} معتبر نیست.`);
    count += snapshot.data[table].length;
  }
  if (count > 15000) invalid('فایل بیش از سقف ۱۵۰۰۰ رکورد بازیابی داخل برنامه است.');
  if (new TextEncoder().encode(JSON.stringify(snapshot.data)).length > 16 * 1024 * 1024) invalid('حجم داده برای بازیابی داخل برنامه بیش از حد مجاز است.');
  return count;
}

function chunks(rows) {
  const result = []; let chunk = [], size = 2;
  for (const row of rows) {
    const json = JSON.stringify(row); const bytes = new TextEncoder().encode(json).length;
    if (bytes > 256 * 1024) invalid('یک رکورد بیش از سقف اندازه بازیابی داخل برنامه است.');
    if (size + bytes + 1 > 256 * 1024 && chunk.length) { result.push(`[${chunk.join(',')}]`); chunk = []; size = 2; }
    chunk.push(json); size += bytes + 1;
  }
  if (chunk.length || !result.length) result.push(`[${chunk.join(',')}]`);
  return result;
}

const projection = columns => columns.map(column => `json_extract(value, '$.${column}') AS ${quote(column)}`).join(',');
function sameRows(left, right, columns) {
  if (left.length !== right.length) return false;
  const counts = new Map(); const key = row => JSON.stringify(columns.map(column => row[column]));
  for (const row of left) counts.set(key(row), (counts.get(key(row)) || 0) + 1);
  for (const row of right) { const value = key(row); if (!counts.get(value)) return false; counts.set(value, counts.get(value) - 1); }
  return true;
}

/** Produce a single transaction plan. The caller adds token consumption and audit in the same batch. */
export async function prepareBackupRestore(d1, target, current, allowed) {
  const cancellationTable='finance_transaction_cancellations',transactionsTable='finance_transactions';
  if(allowed.includes(transactionsTable)&&!allowed.includes(cancellationTable)){
    const sidecar=await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='finance_transaction_cancellations'").all();
    if(sidecar.results.length)invalid('بازیابی گردش باید سابقهٔ ابطال همان نسخه را نیز شامل شود.');
  }
  if(allowed.includes(cancellationTable)&&!allowed.includes(transactionsTable))invalid('بازیابی سابقهٔ ابطال بدون گردش‌های همان نسخه مجاز نیست.');
  // Exactly one additive legacy difference is accepted. Never carry live cancellations
  // across replacement originals; unrelated partial plans leave this table untouched.
  if(allowed.includes(cancellationTable)&&target?.data&&Array.isArray(target.tables)&&
    !Object.hasOwn(target.data,cancellationTable)&&Object.hasOwn(target.data,transactionsTable)&&
    equalNames(target.tables,allowed.filter(name=>name!==cancellationTable))&&equalNames(Object.keys(target.data),target.tables)){
    target={...target,tables:[...target.tables,cancellationTable],data:{...target.data,[cancellationTable]:[]}};
  }
  const recordCount = validateSnapshot(target, allowed); validateSnapshot(current, allowed);
  if(allowed.includes(cancellationTable)){
    const ids=new Set(target.data[transactionsTable].map(row=>row.id));
    if(target.data[cancellationTable].some(row=>!ids.has(row.transaction_id)))invalid('سابقهٔ ابطال به گردش موجود در همین پشتیبان متصل نیست.');
  }
  const tables = new Map();
  for (const name of allowed) {
    const info = await d1.prepare(`PRAGMA table_info(${quote(name)})`).all();
    const columns = info.results.map(row => row.name);
    if (!columns.length) invalid(`ساختار جدول ${name} پیدا نشد.`);
    for (const snapshot of [target, current]) for (const row of snapshot.data[name]) {
      if (!row || typeof row !== 'object' || Array.isArray(row) || !equalNames(Object.keys(row), columns)) invalid(`ستون‌های یک رکورد در ${name} با ساختار فعلی یکسان نیستند؛ بازیابی متوقف شد.`);
      for (const column of info.results) {
        const value = row[column.name];
        if (value !== null && !['string','number'].includes(typeof value)) invalid(`نوع مقدار در ${name}.${column.name} معتبر نیست.`);
        if ((typeof value === 'number' && !Number.isFinite(value)) || (value === null && column.notnull)) invalid(`مقدار الزامی یا عدد در ${name}.${column.name} معتبر نیست.`);
      }
    }
    const foreignKeys = await d1.prepare(`PRAGMA foreign_key_list(${quote(name)})`).all();
    tables.set(name, { columns, dependencies: [...new Set(foreignKeys.results.map(row => row.table))].filter(table => table !== name && allowed.includes(table)) });
  }
  if(tables.has(cancellationTable))tables.get(cancellationTable).dependencies.push(transactionsTable);
  const order = [], visiting = new Set(), visited = new Set();
  const visit = name => {
    if (visited.has(name)) return;
    if (visiting.has(name)) invalid('وابستگی حلقوی جداول به مسیر بازیابی تخصصی نیاز دارد.');
    visiting.add(name); tables.get(name).dependencies.forEach(visit); visiting.delete(name); visited.add(name); order.push(name);
  };
  allowed.forEach(visit);
  const changed = new Set(allowed.filter(name => !sameRows(target.data[name], current.data[name], tables.get(name).columns)));
  // Child rows must be removed first when a changed parent is replaced (RESTRICT/CASCADE).
  let expanded = true;
  while (expanded) { expanded = false; for (const name of order) if (!changed.has(name) && tables.get(name).dependencies.some(parent => changed.has(parent))) { changed.add(name); expanded = true; } }
  const guards = [], inserts = [];
  for (const name of order) {
    const { columns } = tables.get(name); const fields = columns.map(quote).join(',');
    const currentChunks = chunks(current.data[name]);
    guards.push(d1.prepare(`WITH saved AS (${currentChunks.map(() => `SELECT ${projection(columns)} FROM json_each(?)`).join(' UNION ALL ')})
      SELECT CASE WHEN (SELECT COUNT(*) FROM ${quote(name)}) = (SELECT COUNT(*) FROM saved)
        AND NOT EXISTS (SELECT ${fields} FROM ${quote(name)} EXCEPT SELECT ${fields} FROM saved)
        AND NOT EXISTS (SELECT ${fields} FROM saved EXCEPT SELECT ${fields} FROM ${quote(name)})
      THEN 1 ELSE json('BACKUP_RESTORE_CONFLICT') END`).bind(...currentChunks));
    if (changed.has(name) && target.data[name].length) for (const part of chunks(target.data[name])) inserts.push(d1.prepare(`INSERT INTO ${quote(name)} (${fields}) SELECT ${projection(columns)} FROM json_each(?)`).bind(part));
  }
  const statements = [
    ...guards,
    d1.prepare('PRAGMA defer_foreign_keys = ON'),
    ...[...order].reverse().filter(name => changed.has(name)).map(name => d1.prepare(`DELETE FROM ${quote(name)}`)),
    ...inserts,
    d1.prepare("SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM pragma_foreign_key_check) THEN 1 ELSE json('BACKUP_RESTORE_FOREIGN_KEY_CONFLICT') END"),
  ];
  if (statements.length > 750) invalid('تعداد عملیات این فایل از سقف بازیابی داخل برنامه بیشتر است.');
  return { statements, recordCount, tableCount: order.length };
}
