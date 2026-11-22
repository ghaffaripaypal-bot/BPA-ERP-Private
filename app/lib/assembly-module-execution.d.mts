import type {AssemblyModuleDefinition} from './assembly-module-definitions.mjs';
export type ModuleExecutionInput={recordId:string;productName:string;moduleName:string;totalCount:number;healthyCount:number;repairPendingCount?:number;workDate:string;definitionRevisionId:string;referenceSources?:unknown;wasteRows?:Array<{part:string;count:number}>;reusableHolderItemId?:string;tracePairIds?:unknown;traceRepairPairIds?:unknown};
export type ModuleExecutionReceipt={id:string;record_id:string;revision_no:number;created_at:string;definition_revision_id:string;definition:AssemblyModuleDefinition;receipt:Record<string,unknown>};
export function readModuleReceipt(db:D1Database,recordId:string):Promise<ModuleExecutionReceipt|null>;
export type ModuleReferenceOption={id:string;recordId?:string;itemId?:string;name:string;quantity:number;label:string};
export function moduleReferenceOptions(db:D1Database,productName:string,definitions:AssemblyModuleDefinition[]):Promise<ModuleReferenceOption[]>;
export function reusableModuleSources(db:D1Database):Promise<Array<{itemId:string;receiptId?:string;sourceCountId?:string;moduleName:string;available:number;label:string}>>;
export function planModuleExecution(db:D1Database,user:{id:string;displayName:string},input:ModuleExecutionInput):Promise<{statements:D1PreparedStatement[];receipt:Record<string,unknown>;definition:AssemblyModuleDefinition;revisionId:string;previewInputs:Array<{name:string;unit:string;requiredQty:number;availableQty:number;shortage:number;reusable:boolean}>}>;
export function reviseModuleExecution(db:D1Database,user:{id:string;displayName:string},before:Record<string,unknown>,after:Record<string,unknown>,wasteRows:Array<{part:string;count:number}>,options?:{cancel?:boolean}):Promise<D1PreparedStatement[]|null>;
