import type {AssemblyModuleDefinition} from './assembly-module-definitions.mjs';
export type ModuleDefinitionState={revisionId:string;modules:AssemblyModuleDefinition[];aliases:Record<string,string[]>;schemaReady:boolean};
export class AssemblyModuleError extends Error{status:number;code:string;details:Record<string,unknown>;constructor(message:string,status?:number,code?:string,details?:Record<string,unknown>);}
export const BUNDLED_MODULE_REVISION:string;
export function moduleSchemaReady(db:D1Database):Promise<boolean>;
export function readModuleComponentCatalog(db:D1Database):Promise<{id:string;code:string;name:string;unit:string}[]>;
export function readModuleDefinitions(db:D1Database):Promise<ModuleDefinitionState>;
export function definitionRevisionGuard(db:D1Database,revisionId:string):D1PreparedStatement;
export function saveModuleDefinitions(db:D1Database,user:{id:string;displayName:string},payload:{baseRevisionId:string;modules:AssemblyModuleDefinition[];reason:string},permissions:{canManage:boolean;canCreate:boolean}):Promise<ModuleDefinitionState>;
