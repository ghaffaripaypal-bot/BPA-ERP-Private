"use client";
import {Children,cloneElement,isValidElement,type ReactNode,type ReactElement} from 'react';
import type {TableChart} from './ReportChart';
import {CollectionTable} from './CollectionTable';
type Node=ReactElement<{children?:ReactNode;colSpan?:number}>;
/** Reports only: row identity stays stable when sorted; never used in an editable form. */
export function ReportTable({children,label='گزارش',chart}:{children:ReactNode;label?:string;chart?:TableChart}){
 const sections=Children.toArray(children).filter(isValidElement) as Node[];
 const header=sections.find(section=>section.type==='thead');
 const count=Children.count((Children.toArray(header?.props.children)[0] as Node)?.props.children)+1;
 return <CollectionTable label={label} compactMobile chart={chart}>{sections.map((section,i)=>cloneElement(section,{key:i,children:Children.toArray(section.props.children).filter(isValidElement).map((row,index)=>{
   const element=row as Node,cells=Children.toArray(element.props.children);
   if(cells.some(c=>isValidElement<{colSpan?:number}>(c)&&(c.props.colSpan||0)>1))return cloneElement(element,{key:element.key||index,children:cells.map((cell,j)=>isValidElement(cell)?cloneElement(cell as Node,{key:j,colSpan:count}):cell)});
   return cloneElement(element,{key:element.key||index,children:[section.type==='thead'?<th key="row-number">ردیف</th>:<td key="row-number">{(index+1).toLocaleString('fa-IR')}</td>,...cells]});
 }).concat(section.type==='tbody'&&Children.count(section.props.children)===0?[<tr key="empty"><td colSpan={count}>در این بازه نتیجه‌ای ثبت نشده است؛ فیلترها را بررسی یا پاک کنید.</td></tr>]:[])}))}</CollectionTable>;
}
