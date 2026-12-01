import type {AssemblyModuleDefinition} from './assembly-module-definitions.mjs';
export {assemblyModuleFamily} from './assembly-module-family.mjs';
export function eligibleAssemblyModules(modules:AssemblyModuleDefinition[],product:string):AssemblyModuleDefinition[];
export function canCorrectDirectModuleIdentity(definition:AssemblyModuleDefinition,receipt:{referenceSources?:unknown[];tracePairIds?:string[]}):boolean;
