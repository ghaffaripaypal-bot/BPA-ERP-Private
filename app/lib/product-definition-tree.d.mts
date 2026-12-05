import type {AssemblyModuleDefinition,AssemblyModuleInput} from './assembly-module-definitions.mjs';
export type DraftModuleInput=Omit<AssemblyModuleInput,'quantity'>&{quantity:number|string};
export type DraftAssemblyModule=Omit<AssemblyModuleDefinition,'inputs'>&{inputs:DraftModuleInput[]};
export function findModuleTreeChild(index:Map<string,DraftAssemblyModule>,parent:DraftAssemblyModule,input:DraftModuleInput):DraftAssemblyModule|undefined;
export function moveModuleTreeInput(modules:DraftAssemblyModule[],sourceId:string,sourceIndex:number,destinationId:string,beforeIndex?:number):DraftAssemblyModule[];
