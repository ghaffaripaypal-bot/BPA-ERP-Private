export function qcReportOperations(product:{id:string;code:string},sources:Array<Record<string,unknown>>,templates:Array<Record<string,unknown>>):string[];
export function qcReportRemaining(required:string[],links:Array<{operationName:string}>):string[];
