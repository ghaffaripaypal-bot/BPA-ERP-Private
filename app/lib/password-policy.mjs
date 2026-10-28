/** Owner decision 2026-10-28: the previous six-character rule applies to
 * new credentials of every role. No credential or existing row is changed here.
 * Version remains for historical schema compatibility; it is not an access gate.
 */
export const CURRENT_PASSWORD_POLICY_VERSION = 1;
export function evaluateNewPassword(password, _context = {}) {
 const text=typeof password==='string'?password:'';
 const length=Array.from(text).length,minLength=6;
 const conditions={length:length>=minLength};
 const reasons=conditions.length?[]:['length'];
 return {valid:reasons.length===0,code:reasons.length?'WEAK_PASSWORD':null,minLength,length,conditions,reasons,strength:reasons.length?'weak':length>=minLength+4?'longer':'acceptable'};
}
export function passwordPolicyErrorPayload(error) {
 const policy=error?.message==='WEAK_PASSWORD'?error?.passwordPolicy:null;
 if(!policy||policy.minLength!==6||!Array.isArray(policy.reasons))return null;
 return {code:'WEAK_PASSWORD',minLength:6,reasons:policy.reasons.filter(v=>v==='length')};
}
