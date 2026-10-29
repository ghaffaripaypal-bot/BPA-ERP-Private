export function CollectionFilterStatus({resultCount, loadedCount, recordLabel, active, onClear}: {
  resultCount: number;
  loadedCount: number;
  recordLabel: string;
  active: boolean;
  onClear?: () => void;
}) {
  const number = new Intl.NumberFormat('fa-IR');
  return <div className="collection-filter-status">
    <p role="status" aria-atomic="true">
      <span>{number.format(resultCount)} نتیجه از {number.format(loadedCount)} {recordLabel} بارگذاری‌شده</span>
      {active && <strong className="collection-filter-status-active">فیلتر فعال است</strong>}
    </p>
    {onClear && <button type="button" className="secondary" disabled={!active} onClick={onClear}>پاک‌کردن فیلترها</button>}
  </div>;
}
