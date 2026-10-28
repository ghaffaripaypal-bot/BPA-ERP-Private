/** NEW credentials only. Authority must be
 * computed server-side for the target account; never accept client assertions.
 * This module never mutates, returns, hashes or logs credential text.
 */
const common = new Set(['password','password1','password123','password123!','123456','123456789','1234567890','123456789012','qwerty','qwerty123','qwerty123456','letmein','admin','admin123','admin123456','welcome','welcome123','welcome123!','iloveyou','1111111111','0000000000']);
// Acknowledged only when a validated personal password is committed.
export const CURRENT_PASSWORD_POLICY_VERSION = 1;
function comparison(value) {
 return String(value ?? '').normalize('NFKC').toLowerCase()
  .replace(/[۰-۹]/g, c => String(c.charCodeAt(0)-1776))
  .replace(/[٠-٩]/g, c => String(c.charCodeAt(0)-1632));
}
export function evaluateNewPassword(password, context = {}) {
 const authority = context.authority || {};
 const sensitive = ['isOwner','financeView','financeRecord','financeEdit','purchaseApprove'].some(key => authority[key] === true);
 // minLength is a server-resolved UI hint; backend callers supply authority only.
 const minLength = sensitive || context.minLength === 12 ? 12 : 10;
 const text = typeof password === 'string' ? password : '';
 const length = Array.from(text).length;
 const normalized = comparison(text);
 const username = comparison(context.username).trim();
 const mobile = comparison(context.mobile).replace(/[^0-9]/g,'').replace(/^(?:0098|98)(?=9)/,'0').replace(/^(?=9[0-9]{9}$)/,'0');
 const mobileForms = /^09[0-9]{9}$/.test(mobile) ? [mobile, mobile.slice(1)] : [mobile];
 const conditions = {
  length: length >= minLength,
  uncommon: !!normalized.trim() && !common.has(normalized.trim()),
  excludesUsername: !username || !normalized.includes(username),
  excludesMobile: !mobile || !mobileForms.some(value => normalized.replace(/[^0-9]/g,'').includes(value))
 };
 const reasons = Object.entries(conditions).filter(([,passed]) => !passed).map(([key]) => key);
 return {valid: reasons.length === 0, code: reasons.length ? 'WEAK_PASSWORD' : null,
  minLength, length, conditions, reasons,
  strength: reasons.length ? 'weak' : length >= minLength + 4 ? 'longer' : 'acceptable'};
}

/** Project only known policy metadata for authenticated/OTP-verified failures. */
export function passwordPolicyErrorPayload(error) {
 const policy = error?.message === 'WEAK_PASSWORD' ? error?.passwordPolicy : null;
 if (!policy || ![10,12].includes(policy.minLength) || !Array.isArray(policy.reasons)) return null;
 const allowed = ['length','uncommon','excludesUsername','excludesMobile'];
 return {code:'WEAK_PASSWORD',minLength:policy.minLength,reasons:policy.reasons.filter(value => allowed.includes(value))};
}
