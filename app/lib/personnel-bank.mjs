export function maskPersonnelIban(value) {
  const text = String(value ?? '').trim();
  return text ? '•••• ' + (text.length > 4 ? text.slice(-4) : '') : '';
}
export function isMaskedPersonnelBank(value) { return /[•*●…]/u.test(String(value ?? '')); }
