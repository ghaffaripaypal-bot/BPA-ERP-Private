import type {AssemblyModuleDefinition} from './assembly-module-definitions.mjs';
export function assemblyModuleFamily(product:string):'stapler'|'trocar'|'clips'|'';
export function eligibleAssemblyModules(modules:AssemblyModuleDefinition[],product:string):AssemblyModuleDefinition[];
