import {productionMonthForDate,productionPeriod} from './production-period.mjs';
import {reportDate} from './management-report-filters.mjs';

/** @returns {{mode:'production'|'obstacles',period:string,productId:string,filter:string,query:string}} */
export function managerOverviewLocation(search,now=new Date()){
 const params=new URLSearchParams(search),raw=params.get('overview_period')||'';
 const period=/^1[2-6]\d{2}\/(0[1-9]|1[0-2])$/.test(raw)?raw:productionPeriod(productionMonthForDate(reportDate(now.toISOString()))).key;
 const mode=params.get('overview')==='obstacles'?'obstacles':'production';
 const filters=mode==='production'?['remaining']:['shortage','unknown','open','overdue'];
 return {mode,period,productId:params.get('overview_product')||'',filter:filters.includes(params.get('overview_filter')||'')?params.get('overview_filter')||'all':'all',query:params.get('overview_q')||''};
}
export function managerOverviewUrl(state,{home=false}={}){
 const params=new URLSearchParams({view:home?'dashboard':'reports',overview_period:state.period});
 if(!home)params.set('overview',state.mode);
 if(state.productId)params.set('overview_product',state.productId);
 if(state.filter&&state.filter!=='all')params.set('overview_filter',state.filter);
 if(state.query)params.set('overview_q',state.query);
 return '/?'+params;
}
export function managerRowMatches(row,query){
 const normalize=value=>String(value??'').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[\u200c\u200f]/g,' ').toLocaleLowerCase('fa-IR');
 const text=normalize([row.code,row.name,row.productName,row.label,row.id,row.detail,...(row.orderCodes||[]),...(row.products||[])].join(' '));
 return normalize(query).trim().split(/\s+/).filter(Boolean).every(part=>text.includes(part));
}
