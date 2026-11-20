/* eslint-disable @typescript-eslint/no-explicit-any -- declarations for untyped .mjs domain modules; rows and payloads are dynamic ERP records */
export function credentialField(name:unknown):boolean;
export function safeDraftValue(value:unknown):any;
export function draftStorageKey(userId:string,formId:string):string;
export type DraftStore={key:string;subscribe(listener:()=>void):()=>void;version():number;generation():number;hydrating():boolean;finishHydration():void;beginField(field:string):void;get(field:string):any;native():Record<string,any>;restored():boolean;error():string;hasDraft():boolean;edit():void;set(field:string,value:unknown):void;setNative(value:unknown):void;discardNative():void;hydrate(saved:unknown):void;snapshot():any;acknowledgePersistence():void;commit():void;clear():void};
export function createDraftStore(userId:string,formId:string,storage?:Pick<Storage,'getItem'|'setItem'|'removeItem'>):DraftStore;
