"use client";
import {useWorkbookRows} from './useWorkbookRows';
import {Children,Fragment,cloneElement,isValidElement,useId,useState,useRef,type ReactNode,type ReactElement,type ComponentProps} from 'react';
import {compareTableValues,defaultTableSort} from '../lib/ui-feedback.mjs';

type Node=ReactElement<{children?:ReactNode;colSpan?:number;'data-sort-value'?:string|number;onChange?:unknown}>;
const nodes=(children:ReactNode):Node[]=>Children.toArray(children).flatMap(n=>isValidElement(n)?n.type===Fragment?nodes((n as Node).props.children):[n as Node]:[]);
const words=(n:ReactNode):string=>n==null||typeof n==='boolean'?'':typeof n==='string'||typeof n==='number'?String(n):Children.toArray(n).map(child=>isValidElement(child)?words((child as Node).props.children):words(child)).join(' ');
const has=(n:Node,predicate:(n:Node)=>boolean):boolean=>predicate(n)||nodes(n.props.children).some(child=>has(child,predicate));

/** Presentation-only sorting. Entry grids, grouped rows and existing server sort controls keep their own order. */
export function SortableTable({children,rowLimit,...props}:ComponentProps<'table'>&{rowLimit?:number}){
  const sortId=useId();
  const tableRef=useRef<HTMLTableElement>(null);
  const attachRef=(node:HTMLTableElement|null)=>{tableRef.current=node;if(typeof props.ref==='function')props.ref(node);else if(props.ref)props.ref.current=node;};
  const [chosen,setChosen]=useState<{column:number;direction:number;type?:string}|null>(null);
  const sections=nodes(children),head=sections.find(n=>n.type==='thead'),body=sections.find(n=>n.type==='tbody');
  const headerRows=nodes(head?.props.children),headers=nodes(headerRows[0]?.props.children),rows=nodes(body?.props.children);
  const editable=rows.some(row=>has(row,n=>['input','select','textarea'].includes(String(n.type))||typeof n.props.onChange==='function'));
  const controlled=headers.some(cell=>has(cell,n=>n.type==='button'));
  const grouped=rows.length>1&&rows.some(row=>nodes(row.props.children).some(cell=>(cell.props.colSpan||0)>1));
  const enabled=Boolean(head&&body&&headerRows.length===1&&headers.length&&!editable&&!controlled&&!grouped&&rows.every(row=>row.type==='tr'));
  const limitRows=(values:Node[])=>rowLimit===undefined?values:values.slice(0,Math.max(0,rowLimit));

  const names=headers.map(words),sort=chosen||defaultTableSort(names);
  const sorted=sort?[...rows].sort((a,b)=>{
    const ac=nodes(a.props.children)[sort.column],bc=nodes(b.props.children)[sort.column];
    return compareTableValues(ac?.props['data-sort-value']??words(ac),bc?.props['data-sort-value']??words(bc),sort);
  }):rows;
  const visibleRows=limitRows(sorted);
  useWorkbookRows(tableRef,enabled?{headings:names,rows:sorted.map(row=>nodes(row.props.children).map(words))}:null);
  // eslint-disable-next-line react-hooks/immutability -- false positive: handler runs after render and only touches a later-declared setter/DOM node, no render-time mutation
  if(!enabled)return <table {...props} ref={attachRef}>{rowLimit===undefined||!body?children:sections.map(section=>section===body?cloneElement(section,{children:limitRows(rows)}):section)}</table>;
  const nextHead=cloneElement(head!,{children:cloneElement(headerRows[0],{children:headers.map((cell,column)=>{
    const name=names[column],sortable=name&&!/عملیات|اقدام|تاریخچه|پیوست|ویرایش|انتخاب/.test(name);
    if(!sortable)return cell;
    const active=sort?.column===column;
    return cloneElement(cell,{'aria-sort':active?sort.direction===1?'ascending':'descending':'none',children:<button type="button" className="table-sort" onClick={()=>setChosen({column,type:/تاریخ/.test(name)?'date':undefined,direction:active?-sort.direction:/تاریخ/.test(name)?-1:1})}>{cell.props.children}<span aria-hidden="true">{active?sort.direction===1?' ↑':' ↓':' ↕'}</span></button>} as object);
  })})});
  // eslint-disable-next-line react-hooks/immutability -- false positive: handler runs after render and only touches a later-declared setter/DOM node, no render-time mutation
  return <><div className="table-sort-controls no-print"><label htmlFor={sortId}>مرتب‌سازی جدول</label><select id={sortId} value={sort?.column??''} onChange={e=>{const column=Number(e.target.value);setChosen({column,type:/تاریخ/.test(names[column])?'date':undefined,direction:/تاریخ/.test(names[column])?-1:1});}}><option value="" disabled>انتخاب ستون</option>{names.map((name,column)=>name&&!/عملیات|اقدام|تاریخچه|پیوست|ویرایش|انتخاب/.test(name)&&<option key={column} value={column}>{name}</option>)}</select><button type="button" disabled={!sort} onClick={()=>sort&&setChosen({...sort,direction:-sort.direction})}>{sort?.direction===-1?'نزولی ↓':'صعودی ↑'}</button></div><table {...props} ref={attachRef}>{sections.map((section,i)=>section===head?cloneElement(nextHead,{key:i}):section===body?cloneElement(section,{key:i,children:visibleRows}):section)}</table></>;
}
