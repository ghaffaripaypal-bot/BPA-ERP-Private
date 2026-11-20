"use client";
import {useEffect,useRef,type ReactNode} from 'react';
import {containDialogFocus} from '../lib/dialog-focus.mjs';
export function DetailDrawer({title,onClose,children,busy=false}:{title:string;onClose:()=>void;children:ReactNode;busy?:boolean}) {
  const ref=useRef<HTMLElement>(null);
  // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
  const close=useRef(onClose);close.current=onClose;
  useEffect(()=>{
    const dialog=ref.current;if(!dialog)return;
    const previous=document.activeElement as HTMLElement|null;
    const overflow=document.body.style.overflow;
    const release=containDialogFocus(dialog);
    document.body.style.overflow='hidden';dialog.querySelector<HTMLElement>('button')?.focus();
    return ()=>{document.body.style.overflow=overflow;release();if(previous?.isConnected)previous.focus();};
  },[]);
  return <div className="detail-drawer-backdrop" role="presentation" onClick={event=>{if(event.target===event.currentTarget&&!busy&&!ref.current?.querySelector('.action-dialog'))close.current();}}><aside ref={ref} role="dialog" aria-modal="true" tabIndex={-1} className="detail-drawer" aria-label={title} onKeyDownCapture={event=>{
    if(event.key!=='Escape')return;
    event.preventDefault();
    if(!busy&&!ref.current?.querySelector('.action-dialog'))close.current();
  }}>
    <div className="detail-drawer-content"><header className="detail-drawer-head no-print"><h2>{title}</h2><button type="button" className="secondary" disabled={busy} onClick={onClose} aria-label="بستن جزئیات و بازگشت به فهرست">بستن ×</button></header>{children}</div>
  </aside></div>;
}
