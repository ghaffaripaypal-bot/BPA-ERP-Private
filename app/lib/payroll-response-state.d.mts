export function createPayrollResponseGate(): {begin():number;isCurrent(ticket:number):boolean;invalidate():void};
export function payrollFormSnapshot(values:Iterable<[string,FormDataEntryValue]>):string;
