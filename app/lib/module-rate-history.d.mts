export type ModuleRate = {moduleName:string;minPerHour:number;maxPerHour:number;effectiveFrom:string};
export function effectiveModuleRate(history:ModuleRate[]|undefined,productName:string,option:{label:string;title?:string}|undefined,workDate:string):ModuleRate|undefined;
export function moduleRateError(minPerHour:number,maxPerHour:number,effectiveFrom:string):string;
