// Migrate valid historical test callers to FIN02's explicit direction contract.
// Missing/invalid-direction regression tests use the raw route directly.
export function explicitFinancePayload(payload){
 if(!['save-transaction','update-transaction','save-tehran-payment','update-tehran-payment'].includes(payload.action)||Object.hasOwn(payload,'direction'))return payload;
 return {...payload,direction:/[1-9۱-۹١-٩]/.test(String(payload.debit??''))?'debit':'credit'};
}
