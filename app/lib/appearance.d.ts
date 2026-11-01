export const MAX_BACKGROUND_BYTES:number;
export function appearanceTheme(value:unknown):'light'|'dark';
export function backgroundImageType(bytes:Uint8Array):string;
export function ownsBackground(key:string,userId:string,metadata:Record<string,string>|undefined):boolean;
