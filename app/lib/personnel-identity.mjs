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

// Device reports use an independent employee number and displayed name. Resolve
// both pieces of evidence before binding a day to a personnel record.
export function resolveAttendanceIdentity(personnel,deviceCode,personnelName,aliases){
  const code=normalizePersonnelIdentity(deviceCode),name=normalizePersonnelIdentity(personnelName);
  const byCode=code?personnel.filter(p=>[p.personnelNo,p.deviceCode].some(v=>v&&normalizePersonnelIdentity(v)===code)):[];
  const byName=name?personnel.filter(p=>normalizePersonnelIdentity(p.fullName)===name):[];
  const approved=name&&aliases?.get(name);
  if(approved){
    const person=personnel.find(candidate=>candidate.id===approved);
    const conflictingCode=byCode.some(candidate=>candidate.id!==approved);
    const conflictingName=byName.some(candidate=>candidate.id!==approved);
    if(!person||conflictingCode||conflictingName)return {conflict:true};
    return {person,conflict:false};
  }
  if(byCode.length>1)return {conflict:true};
  if(byCode.length){
    const person=byCode[0];
    if(byName.length&&!byName.includes(person))return {conflict:true};
    if(name&&!byName.length&&findPersonnelIdentityMatch(personnel,'',personnelName)!==person)return {conflict:true};
    return {person,conflict:false};
  }
  if(byName.length>1)return {conflict:true};
  return {person:byName[0]||findPersonnelIdentityMatch(personnel,'',personnelName),conflict:false};
}

export function extractAttendanceBlockIdentity(headerRows) {
  const label = (cell) => normalizePersonnelIdentity(cell).replace(/[:：]/g, "");
  const nameLabel = (cell) => ["پرسنل", "نامپرسنل", "نامونامخانوادگی"].includes(label(cell));
  const codeLabel = (cell) => ["کدپرسنلی", "شمارهپرسنلی"].includes(label(cell));
  // Group metadata on the preceding line has its own group number. Read
  // the individual labels on the same row, never a neighbouring group's values.
  const personHeaders = headerRows.filter(cells => cells.some(nameLabel) && cells.some(codeLabel));
  const row = personHeaders.find(cells => cells.some(cell => label(cell) === "گزارشفردی")) || personHeaders[0];
  if (!row) return {deviceCode: "", personnelName: ""};
  const nameIndex = row.findIndex(nameLabel);
  const codeIndex = row.findIndex(codeLabel);
  const adjacent = (index, direction) => {
    for (let i = index + direction; i >= 0 && i < row.length; i += direction) {
      const value = String(row[i] ?? "").trim();
      if (value) return nameLabel(value) || codeLabel(value) || ["شناسه","گزارشفردی"].includes(label(value)) || /[:：]/.test(value) ? "" : value;
    }
    return "";
  };
  // Different exports place values before or after all the labels.
  const candidates = [-1, 1].map(direction => {
    const code = latinDigits(adjacent(codeIndex, direction));
    return {deviceCode: /^\d+$/.test(code) ? code : "", personnelName: adjacent(nameIndex, direction)};
  });
  const hasName = candidate => /\p{L}/u.test(candidate.personnelName);
  return candidates.find(candidate => candidate.deviceCode && hasName(candidate))
    || candidates.find(hasName)
    || candidates.find(candidate => candidate.deviceCode)
    || {deviceCode: "", personnelName: ""};
}

export function isDailyLeaveStatus(value) {
  const normalized = normalizePersonnelIdentity(value);
  return normalized.includes("مرخصیروزانه") || normalized.includes("روزانهمرخصی");
}
