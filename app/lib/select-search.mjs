export function normalizeSelectSearch(value) {
  return String(value ?? "")
    .toLocaleLowerCase("fa")
    .replace(/[يي]/g, "ی")
    .replace(/ى/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/\u200c/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Search dialogs are intentionally opt-in. Turning every long native select
// into a dialog made ordinary forms lose their expected focus and selection
// behavior, especially on touch devices.
export function shouldUseSelectSearch({ searchableSelect, nativeSelect, disabled, multiple } = {}) {
  return searchableSelect === "true" && nativeSelect !== "true" && !disabled && !multiple;
}

export function filterSelectOptions(options, query, selectedValue = "", limit = 100) {
  const normalizedQuery = normalizeSelectSearch(query);
  const matches = options.filter((option) =>
    normalizeSelectSearch(`${option.label} ${option.group || ""} ${option.value}`)
      .includes(normalizedQuery),
  );
  if (matches.length <= limit) return { matches, total: matches.length };
  const selected = matches.find((option) => option.value === selectedValue);
  const visible = selected
    ? [selected, ...matches.filter((option) => option !== selected)].slice(0, limit)
    : matches.slice(0, limit);
  return { matches: visible, total: matches.length };
}

export function nextEnabledOptionIndex(options, currentIndex, direction) {
  if (!options.length) return -1;
  let next = Math.min(Math.max(currentIndex, 0), options.length - 1);
  for (let attempt = 0; attempt < options.length; attempt += 1) {
    next = (next + direction + options.length) % options.length;
    if (!options[next]?.disabled) return next;
  }
  return currentIndex;
}

export function commitSelectValue(target, value, createEvent = (type) => new Event(type, { bubbles: true })) {
  const selectPrototype = globalThis.HTMLSelectElement?.prototype;
  const nativeSetter = selectPrototype
    ? Object.getOwnPropertyDescriptor(selectPrototype, "value")?.set
    : undefined;
  if (nativeSetter) nativeSetter.call(target, value);
  else target.value = value;
  target.dispatchEvent(createEvent("input"));
  target.dispatchEvent(createEvent("change"));
  return target.value;
}
