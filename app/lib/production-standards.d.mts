export const performanceStandards:Array<{moduleName:string;minPerHour:number;maxPerHour:number}>;
export function moduleStandard(productName:string,option?:{label:string;title?:string}):typeof performanceStandards[number]|undefined;
