export function payrollImportReceiptDetail(input:{status:string;unmatched?:Iterable<string>|ReadonlyArray<string>;error?:string}):string;
export function parsePayrollImportReceipt(detailJson?:string|null):{status:string;unmatched:string[];error?:string};
