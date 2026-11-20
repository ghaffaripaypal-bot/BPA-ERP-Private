'use client';
import {useEffect,useRef,type RefObject} from 'react';
export type WorkbookRows={headings:string[];rows:unknown[][]};
/** The page export asks mounted tables for their complete filtered presentation model. */
export function useWorkbookRows(table:RefObject<HTMLTableElement|null>,model:WorkbookRows|null){
 // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
 const current=useRef(model);current.current=model;
 useEffect(()=>{const collect=(event:Event)=>{const target=(event as CustomEvent).detail;if(table.current&&current.current&&target instanceof Map)target.set(table.current,current.current);};document.addEventListener('bpa:collect-workbook',collect);return()=>document.removeEventListener('bpa:collect-workbook',collect);},[table]);
}
