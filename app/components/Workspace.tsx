"use client";
import {useEffect,useRef,type ReactNode,type ComponentProps,type KeyboardEvent} from 'react';

export function WorkspaceHeading({title,description,meta,children}:{title:string;description?:ReactNode;meta?:ReactNode;children?:ReactNode}){
 return <header className="bpa-heading"><div><h1>{title}</h1>{description&&<p className="bpa-heading-description">{description}</p>}</div>{(meta||children)&&<div className="bpa-heading-actions">{meta&&<span className="bpa-heading-meta">{meta}</span>}{children}</div>}</header>;
}
export function ActionButton({tone='primary',busy=false,busyLabel='در حال انجام…',children,className='',disabled,type='button',...props}:ComponentProps<'button'>&{tone?:'primary'|'secondary'|'danger';busy?:boolean;busyLabel?:string}){
 return <button {...props} type={type} className={`bpa-button bpa-button-${tone} ${className}`} disabled={disabled||busy} aria-busy={busy||undefined}>{busy?busyLabel:children}</button>;
}
export function WorkspaceCard({title,description,actions,children,className=''}:{title?:string;description?:ReactNode;actions?:ReactNode;children:ReactNode;className?:string}){
 return <section className={`panel bpa-surface ${className}`}>{(title||actions)&&<div className="bpa-surface-heading"><div>{title&&<h2>{title}</h2>}{description&&<p className="muted">{description}</p>}</div>{actions}</div>}{children}</section>;
}
export function StatusNotice({tone='info',children}:{tone?:'info'|'success'|'warning'|'error';children:ReactNode}){
 return <div className={`bpa-status bpa-status-${tone}`} role={tone==='error'?'alert':'status'}>{children}</div>;
}
export function WorkspaceSubnav({label,items,active,onChange}:{label:string;items:Array<{id:string;label:string}>;active:string;onChange:(id:string)=>void}){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{ref.current?.querySelector<HTMLElement>("[aria-selected='true']")?.scrollIntoView({block:'nearest',inline:'center'});},[active]);
 const move=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
  let next:number;if(event.key==='ArrowLeft')next=(index+1)%items.length;else if(event.key==='ArrowRight')next=(index-1+items.length)%items.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=items.length-1;else return;
  event.preventDefault();ref.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus();
 };
 return <div ref={ref} className="workspace-subnav bpa-subnav no-print" role="tablist" aria-label={label}>{items.map((item,index)=><button type="button" role="tab" aria-selected={active===item.id} tabIndex={active===item.id||!items.some(x=>x.id===active)&&index===0?0:-1} className={active===item.id?'active':''} key={item.id} onKeyDown={event=>move(event,index)} onClick={()=>onChange(item.id)}>{item.label}</button>)}</div>;
}
