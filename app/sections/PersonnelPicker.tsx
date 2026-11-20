"use client";
import { useId, useState } from "react";

type Person = { id: string; fullName: string; personnelNo: string };
export function PersonnelPicker({ label, value, people, onChange, disabled = false, unavailable = [] }: {
  label: string; value: string; people: Person[]; onChange: (id: string) => void;
  disabled?: boolean; unavailable?: string[];
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = people.find(person => person.id === value);
  const normalize = (text: string) => text.replace(/ي/g, "ی").replace(/ك/g, "ک").toLowerCase().trim();
  const matches = people.filter(person => normalize(`${person.fullName} ${person.personnelNo}`).includes(normalize(query)));
  return <div className="personnel-picker" role="presentation" data-personnel-picker={label}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); setOpen(false); event.currentTarget.querySelector<HTMLButtonElement>(".personnel-picker-trigger")?.focus(); } }}>
    <label htmlFor={id}>{label}</label>
    <button id={id} type="button" className="personnel-picker-trigger" disabled={disabled}
      aria-expanded={open} aria-controls={`${id}-choices`} onClick={() => { setQuery(""); setOpen(!open); }}>
      <span>{selected ? `${selected.fullName} · ${selected.personnelNo}` : "انتخاب پرسنل"}</span><span aria-hidden="true">⌄</span>
    </button>
    {open && <div id={`${id}-choices`} className="personnel-picker-choices">
      {/* eslint-disable-next-line jsx-a11y/no-autofocus -- intentional focus on a newly opened dialog/search field */}
      <input autoFocus type="search" aria-label={`جست‌وجوی ${label}`} placeholder="نام یا کد پرسنلی…" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} />
      <div className="personnel-picker-results" aria-label={`فهرست ${label}`}>
        {matches.map(person => <button type="button" key={person.id} data-personnel-id={person.id}
          aria-pressed={person.id === value} disabled={disabled || unavailable.includes(person.id)}
          onClick={() => { onChange(person.id); setOpen(false); document.getElementById(id)?.focus(); }}>
          {person.fullName} · {person.personnelNo}{person.id === value ? " ✓" : ""}
        </button>)}
        {!matches.length && <p role="status">پرسنلی پیدا نشد.</p>}
      </div>
    </div>}
  </div>;
}
