/* eslint-disable @typescript-eslint/no-explicit-any -- declarations for untyped .mjs domain modules; rows and payloads are dynamic ERP records */
export function readDraftFiles(key:string):Promise<Record<string,File[]>|undefined>;
export function writeDraftFiles(key:string,files:Record<string,any>|null):Promise<unknown>;
export function clearDraftFiles(key:string):Promise<unknown>;
