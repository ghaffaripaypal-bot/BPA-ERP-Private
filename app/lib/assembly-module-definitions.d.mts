export type AssemblySourceRow={row:number;ParentItemCode:string;ComponentItemCode:string;QtyPer:number};
export type AssemblySourceDocument={schemaVersion:1;sources:{family:string;file:string;sheet:string;sha256:string;rows:AssemblySourceRow[]}[]};
export type AssemblyModuleInput={name:string;quantity:number;unit:string;source:unknown;moduleId?:string;catalogItemId?:string};
export type AssemblyModuleDefinition={id:string;family:string;name:string;displayName?:string;code?:string;kind:'module'|'qc'|'disassembly';inputs:AssemblyModuleInput[];references:string[];source:unknown;productScope?:Record<string,string|number|boolean>;referenceStatus?:string;outputs?:{name:string;quantity:number;unit:string;disposition:string}[];scrapReferences?:string[];reusePredecessor?:string};
export function buildAssemblyModuleDefinitions(source:AssemblySourceDocument):{schemaVersion:number;modules:AssemblyModuleDefinition[];aliases:Record<string,string[]>};
export function validateAssemblyModuleDefinitions(modules:AssemblyModuleDefinition[]):boolean;
export function directModuleRequirements(module:AssemblyModuleDefinition,count:number):{name:string;quantity:number;unit:string;moduleId?:string;catalogItemId?:string}[];
