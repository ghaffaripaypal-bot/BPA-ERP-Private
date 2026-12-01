import type {AssemblyModuleDefinition} from './assembly-module-definitions.mjs';
export function assemblyModuleFamily(product:string):'stapler'|'trocar'|'clips'|'';
export function eligibleAssemblyModules(modules:AssemblyModuleDefinition[],product:string):AssemblyModuleDefinition[];
export function usesAssemblyMarking(product:string,module:string):boolean;
export function canCorrectDirectModuleIdentity(definition:AssemblyModuleDefinition,receipt:{referenceSources?:unknown[];tracePairIds?:string[]}):boolean;
