/* eslint-disable @typescript-eslint/no-explicit-any -- declarations for untyped .mjs domain modules; rows and payloads are dynamic ERP records */
export function productionSupervisorAccount(user:{id:string}):boolean;
export function sharedTrocarName(value:string):string;
export function isSharedTrocar(value:string):boolean;
export function isSharedTrocarLabelAttachment(productName:string,moduleName:string):boolean;
type CommonTrocarAssembly={name:string;routeProduct:string;members:string[];stageKeys:string[]};
export const commonOpticalCannulaAssembly:CommonTrocarAssembly;
export function commonTrocarAssembly(value:string):CommonTrocarAssembly|undefined;
export function activityProductMatches(productName:string,selection:string):boolean;
export function activityProducts(products:any[],options?:{recordMode?:string;includeReadyObservations?:boolean;includeForcepsObservations?:boolean}):any[];
export function leakTestParts(productName?:string):('canula'|'ultrasonic')[];
export function leakDefectReasons(moduleName:string,reasons?:string[],productName?:string):string[];

export function requestStockLabel(item:{itemName:string}):string;

export const supportActivities:string[];
export function supportWorkRequired(name:string):boolean;
export function disassemblyActivity(name:string):boolean;
export function validateModuleOperation(input:any,counts:{moduleName:string;totalCount:number;healthyCount:number;repairPendingCount:number;activityName?:string;productName?:string},options?:{allowLegacySupport?:boolean;productName?:string;allowLegacyLeakTests?:boolean}):any;

export function duplicateProductionOriginal(record:any,records:any[]):any;
export function productionRecordStatus(record:any):string;
export const productionRecordStatusLabels:Record<string,string>;
export function supportPartSuggestions(activityName: string, partNames: string[]): string[];
export function supportSizeSuggestions(activityName: string): string[];
