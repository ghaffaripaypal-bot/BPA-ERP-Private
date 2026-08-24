function latinDigits(value) {
  return String(value ?? "")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}

export function normalizePersonnelIdentity(value) {
  return latinDigits(value)
    .trim()
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/اسمعیل/g, "اسماعیل")
    .replace(/^(?:خانم|آقای|اقای)\s+/, "")
    .replaceAll("‌", "")
    .replaceAll("‍", "")
    .replace(/[\s._\-/]+/g, "")
    .toLocaleLowerCase("fa-IR");
}

function editDistance(left, right) {
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[right.length];
}

export function findPersonnelIdentityMatch(personnel, deviceCode, personnelName) {
  const normalizedCode = normalizePersonnelIdentity(deviceCode);
  const normalizedName = normalizePersonnelIdentity(personnelName);
  const byCode = personnel.find((person) =>
    [person.personnelNo, person.deviceCode].some(
      (value) => value && normalizePersonnelIdentity(value) === normalizedCode,
    ),
  );
  if (byCode) return byCode;
  const exact = personnel.find(
    (person) => normalizePersonnelIdentity(person.fullName) === normalizedName,
  );
  if (exact || normalizedName.length < 5) return exact;
  const candidates = personnel
    .map((person) => {
      const candidate = normalizePersonnelIdentity(person.fullName);
      const shorter = Math.min(candidate.length, normalizedName.length);
      const prefix = shorter >= 6 && (
        candidate.startsWith(normalizedName) || normalizedName.startsWith(candidate)
      );
      const distance = editDistance(candidate, normalizedName);
      const threshold = shorter >= 12 ? 2 : 1;
      return { person, prefix, distance, eligible: prefix || distance <= threshold };
    })
    .filter((candidate) => candidate.eligible)
    .sort((left, right) => Number(right.prefix) - Number(left.prefix) || left.distance - right.distance);
  if (!candidates.length) return undefined;
  if (candidates.length > 1 && candidates[0].prefix === candidates[1].prefix && candidates[0].distance === candidates[1].distance) {
    return undefined;
  }
  return candidates[0].person;
}

export function extractAttendanceBlockIdentity(headerRows) {
  const identityRow = headerRows.find((row) => row.some((cell) => {
    const label = normalizePersonnelIdentity(cell);
    return label.includes("پرسنل") && !label.includes("کدپرسنلی");
  })) || [];
  const personnelLabelIndex = identityRow.findIndex((cell) => {
    const label = normalizePersonnelIdentity(cell);
    return label.includes("پرسنل") && !label.includes("کدپرسنلی");
  });
  const codeLabelIndex = identityRow.findIndex((cell) =>
    normalizePersonnelIdentity(cell).includes("کدپرسنلی"),
  );
  const previousValue = (index, predicate = () => true) => {
    for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
      const value = String(identityRow[cursor] ?? "").trim();
      if (value && predicate(value)) return value;
    }
    return "";
  };
  const personnelName = previousValue(personnelLabelIndex);
  const deviceCode = latinDigits(previousValue(
    codeLabelIndex,
    (value) => /^\s*[۰-۹٠-٩0-9]+\s*$/.test(value),
  )).trim();
  return { deviceCode, personnelName };
}

export function isDailyLeaveStatus(value) {
  const normalized = normalizePersonnelIdentity(value);
  return normalized.includes("مرخصیروزانه") || normalized.includes("روزانهمرخصی");
}
