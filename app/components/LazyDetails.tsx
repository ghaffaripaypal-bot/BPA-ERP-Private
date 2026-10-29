"use client";
import {useState, type ReactNode} from 'react';
// Mount on first expansion; retain entered draft fields when subsequently closed.
export function LazyDetails({summary,children,className,initiallyOpen=false}: {summary: ReactNode;children: ReactNode;className?: string;initiallyOpen?:boolean}) {
  const [visited,setVisited] = useState(initiallyOpen);
  const [open,setOpen] = useState(initiallyOpen);
  return <details className={className} open={open} onToggle={event => {setOpen(event.currentTarget.open);if(event.currentTarget.open)setVisited(true);}}>{summary}{visited && children}</details>;
}
