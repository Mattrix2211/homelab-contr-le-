import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { mdiDotsHorizontal } from "@mdi/js";

// Squale design system — interactive controls (B3-02). Visual reference: the Calendar page (pill segments, round icon buttons, calm density).

export function Icon({ path, size = 18 }: { path: string; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false" fill="currentColor"><path d={path} /></svg>;
}

export function IconButton({ path, label, onClick, tone, disabled }: { path: string; label: string; onClick?: () => void; tone?: "danger"; disabled?: boolean }) {
  return <button type="button" className={`ds-iconbtn${tone ? ` ds-iconbtn--${tone}` : ""}`} aria-label={label} title={label} onClick={onClick} disabled={disabled}><Icon path={path} /></button>;
}

export interface SegOption<T extends string> { value: T; label: ReactNode; count?: number; disabled?: boolean }
/** Pill-shaped segmented control. mode="tabs" for views of a page (role tablist), "choice" for a form value (role radiogroup). */
export function Segmented<T extends string>({ options, value, onChange, label, mode = "choice", size = "md", fill }: { options: SegOption<T>[]; value: T; onChange: (v: T) => void; label: string; mode?: "tabs" | "choice"; size?: "sm" | "md"; fill?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const enabled = options.filter((o) => !o.disabled); const cur = enabled.findIndex((o) => o.value === options[i].value);
    const next = enabled[(cur + (e.key === "ArrowRight" ? 1 : -1) + enabled.length) % enabled.length];
    onChange(next.value);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLButtonElement>(`[data-v="${next.value}"]`)?.focus());
  };
  return (
    <div ref={ref} className={`ds-seg ds-seg--${size}${fill ? " ds-seg--fill" : ""}`} role={mode === "tabs" ? "tablist" : "radiogroup"} aria-label={label}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" data-v={o.value} disabled={o.disabled} tabIndex={on ? 0 : -1} onKeyDown={(e) => move(e, i)} onClick={() => onChange(o.value)}
            {...(mode === "tabs" ? { role: "tab", "aria-selected": on } : { role: "radio", "aria-checked": on })}>
            {o.label}{o.count !== undefined && <span className="ds-seg__count">{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className="ds-switch" onClick={() => onChange(!checked)}><span /></button>;
}

/** Filter chips: one or several selected values. */
export function Chips<T extends string>({ options, value, onChange, label, multiple }: { options: { value: T; label: string }[]; value: T[]; onChange: (v: T[]) => void; label: string; multiple?: boolean }) {
  return (
    <div className="ds-chips" role="group" aria-label={label}>
      {options.map((o) => {
        const on = value.includes(o.value);
        return <button key={o.value} type="button" className="ds-chip" aria-pressed={on} onClick={() => onChange(multiple ? (on ? value.filter((x) => x !== o.value) : [...value, o.value]) : on ? [] : [o.value])}>{o.label}</button>;
      })}
    </div>
  );
}

export interface MenuItem { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean }
/** "⋯" overflow menu: replaces a row of permanent buttons. Keyboard (arrows, Esc, focus return), outside click; bottom sheet on phones. */
export function MenuButton({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null); const list = useRef<HTMLDivElement>(null); const id = useId();
  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const out = (e: MouseEvent) => { if (!list.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", out); return () => document.removeEventListener("mousedown", out);
  }, [open]);
  const close = () => { setOpen(false); btn.current?.focus(); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const els = [...(list.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const i = els.indexOf(document.activeElement as HTMLButtonElement);
    els[(i + (e.key === "ArrowDown" ? 1 : -1) + els.length) % els.length]?.focus();
  };
  return (
    <span className="ds-menu">
      <button ref={btn} type="button" className="ds-iconbtn" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)}><Icon path={mdiDotsHorizontal} /></button>
      {open && (<>
        <div className="ds-menu__scrim" onClick={() => setOpen(false)} />
        <div ref={list} id={id} className="ds-menu__list" role="menu" aria-label={label} onKeyDown={key}>
          {items.map((it) => <button key={it.label} type="button" role="menuitem" disabled={it.disabled} className={it.danger ? "is-danger" : undefined} onClick={() => { setOpen(false); it.onSelect(); }}>{it.label}</button>)}
        </div>
      </>)}
    </span>
  );
}

const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
/** Date picker made of quick choices (none / today / tomorrow) + a native date field only when "Choisir". */
export function DateQuick({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const today = iso(new Date()); const tomorrow = iso(new Date(Date.now() + 86400000));
  const mode = !value ? "none" : value === today ? "today" : value === tomorrow ? "tomorrow" : "pick";
  const [forcePick, setForcePick] = useState(false);
  const cur = forcePick && mode !== "pick" ? "pick" : mode;
  return (
    <div className="ds-datequick">
      <Segmented label={label} value={cur} size="sm" onChange={(v) => { setForcePick(v === "pick"); onChange(v === "none" ? "" : v === "today" ? today : v === "tomorrow" ? tomorrow : value || today); }}
        options={[{ value: "none", label: "Aucune" }, { value: "today", label: "Aujourd’hui" }, { value: "tomorrow", label: "Demain" }, { value: "pick", label: "Choisir…" }]} />
      {cur === "pick" && <input type="date" aria-label={`${label} (date)`} value={value} onChange={(e) => onChange(e.target.value)} />}
    </div>
  );
}
