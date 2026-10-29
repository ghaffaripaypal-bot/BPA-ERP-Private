import type {ReactNode} from 'react';
/** IDs must come from the API; a displayed code is never used as a record ID. */
export function ReportSourceLink({kind,id,children}:{kind:'plan'|'order'|'lot';id?:string|null;children:ReactNode}){
 const value=id?.trim();
 const params:Record<string,string>=kind==='plan'?{view:'plan',plan:value||''}:kind==='order'?{view:'forms',form:'production',order:value||''}:{view:'lot-traceability',lot:value||''};
 return value?<a href={'?'+new URLSearchParams(params)}><bdi dir="ltr">{children}</bdi></a>:<bdi dir="ltr">{children||'—'}</bdi>;
}
