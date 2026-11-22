export function groupDailyReportPenalties(penalties) {
  const groups = new Map();
  for (const row of penalties) {
    const key = row.personnelId ? 'person:' + row.personnelId : 'user:' + row.userId;
    if (!groups.has(key)) groups.set(key, {key, name: row.personnelName || row.userName, linked: Boolean(row.personnelId), totalRial: 0, rows: []});
    const group = groups.get(key);
    group.rows.push(row);
    if (row.status !== 'excused_leave') group.totalRial += Number(row.amountRial);
  }
  return [...groups.values()];
}
