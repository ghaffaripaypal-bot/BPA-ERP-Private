"use client";
import {useState, type ReactNode} from 'react';
// Mount on first expansion; retain entered draft fields when subsequently closed.
export function LazyDetails({summary,children,className}: {summary: ReactNode;children: ReactNode;className?: string}) {
  const [visited,setVisited] = useState(false);
  return <details className={className} onToggle={event => {if(event.currentTarget.open)setVisited(true);}}>{summary}{visited && children}</details>;
}
