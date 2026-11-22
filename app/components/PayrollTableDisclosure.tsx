"use client";

import {useId, useState, type ReactNode} from "react";

export function PayrollTableDisclosure({label, children}: {label: string; children: ReactNode}) {
  const [expanded, setExpanded] = useState(true);
  const id = useId();
  return <>
    <button type="button" className="secondary" aria-controls={id} aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>
      {expanded ? "جمع‌کردن" : "نمایش"} جدول {label}
    </button>
    <div id={id} hidden={!expanded}>{children}</div>
  </>;
}
