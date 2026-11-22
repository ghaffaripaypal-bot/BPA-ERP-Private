"use client";
import { useEffect, useState } from "react";
import { faDigits } from "../lib/task-dates.mjs";

export type TaskNavCounters = { open: number; overdue: number; messages: number };

/** Keep each account's unread indicators tied to the server's own read receipts. */
export function useTaskNavCounters(userId:string, tasks:boolean, chat:boolean, view:string) {
  const [value,setValue]=useState<{owner:string;tasks:TaskNavCounters|null;chat:number}>({owner:"",tasks:null,chat:0});
  useEffect(()=>{
    if(!userId || (!tasks && !chat))return;
    let active=true, generation=0;
    const load=()=>{
      if(document.visibilityState!=="visible")return;
      const ticket=++generation;
      const read=async (kind:"tasks"|"chat",url:string)=>{
        try {
          const response=await fetch(url,{credentials:"same-origin",cache:"no-store"});
          if(!response.ok)return;
          const data=await response.json();
          if(!active || ticket!==generation)return;
          const update=kind==="chat"?{chat:Number(data.unread||0)}:{tasks:{open:Number(data.counters.open||0),
            overdue:Number(data.counters.overdue||0),messages:Number(data.counters.unreadTaskMessages||0)+Number(data.counters.unseenMentions||0)+Number(data.counters.unreadAssignments||0)}};
          setValue(previous=>({...((previous.owner===userId)?previous:{owner:userId,tasks:null,chat:0}),...update}));
        }catch{/* Preserve the last confirmed counts during an offline interval. */}
      };
      if(tasks)void read("tasks","/api/tasks?scope=counters");
      if(chat)void read("chat","/api/chat?scope=unread");
    };
    load();
    const timer=window.setInterval(load,60_000);
    document.addEventListener("visibilitychange",load);
    window.addEventListener("bpa:tasks-changed",load);
    window.addEventListener("bpa:chat-read",load);
    return ()=>{active=false;window.clearInterval(timer);document.removeEventListener("visibilitychange",load);
      window.removeEventListener("bpa:tasks-changed",load);window.removeEventListener("bpa:chat-read",load);};
  },[userId,tasks,chat,view]);
  return {tasks:userId&&value.owner===userId&&tasks?value.tasks:null,chat:userId&&value.owner===userId&&chat?value.chat:0};
}

export function UnreadNavDot({label}:{label:string}) {
  return <i className="unread-nav-dot" role="img" aria-label={label} title={label}/>;
}

export function TaskNavBadges({ counters, compact = false }: { counters: TaskNavCounters | null; compact?: boolean }) {
  if (!counters || (!counters.open && !counters.overdue && !counters.messages)) return null;
  const label = [counters.open ? `${faDigits(counters.open)} وظیفهٔ باز` : "", counters.overdue ? `${faDigits(counters.overdue)} عقب‌افتاده` : "",
    counters.messages ? `${faDigits(counters.messages)} پیام یا اشارهٔ خوانده‌نشده در کارتابل` : ""].filter(Boolean).join("، ");
  if (compact) return <i className={`nav-badge ${counters.overdue ? "bad" : counters.open ? "ok" : "msg"}`} aria-label={label}>{faDigits(counters.overdue || counters.open || counters.messages)}</i>;
  return <span className="nav-badges" aria-label={label} role="img">
    {counters.open > 0 && <i className="nav-badge ok" aria-hidden="true">{faDigits(counters.open)}</i>}
    {counters.overdue > 0 && <i className="nav-badge bad" aria-hidden="true">{faDigits(counters.overdue)}</i>}
    {counters.messages > 0 && <i className="nav-badge msg" aria-hidden="true">{faDigits(counters.messages)}</i>}
  </span>;
}
