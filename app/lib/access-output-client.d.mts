export function activeAccessScope():string;
export function visibleOutputScopes():string[];
export function authorizeOutput(action:'export'|'print',scope?:string,fetcher?:typeof fetch,accountId?:string):Promise<void>;
export function authorizedPrint(scope?:string):Promise<void>;
