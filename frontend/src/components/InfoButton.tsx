import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { mdiInformationOutline } from "@mdi/js";

// Contextual help (Master Design System). Native <dialog>: focus trap, Esc, focus return and a11y semantics
// come from the platform (no extra dependency). Desktop: popover anchored to the button, clamped to the viewport.
// Phone (<= 640px): bottom sheet. Closes on Esc, outside tap, or the close button.
// Use ONLY for explanations, examples and calculation methods — never for errors, warnings, confirmations or
// input constraints, which must stay visible.
export function InfoButton({ title, children, label }: { title: string; children: ReactNode; label?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      const b = btn.current?.getBoundingClientRect();
      if (b && window.innerWidth > 640) {
        const w = Math.min(360, window.innerWidth - 24);
        d.style.width = `${w}px`;
        d.style.left = `${Math.max(12, Math.min(b.left, window.innerWidth - w - 12))}px`;
        const below = b.bottom + 8;
        d.style.top = `${Math.min(below, Math.max(12, window.innerHeight - d.offsetHeight - 12))}px`;
      } else { d.style.left = ""; d.style.top = ""; d.style.width = ""; }
    }
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <>
      <button ref={btn} type="button" className="info-btn" aria-label={label ?? `Aide : ${title}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiInformationOutline} /></svg>
      </button>
      <dialog ref={ref} className="info-pop" aria-labelledby={id} onClose={() => setOpen(false)} onClick={(e) => { if (e.target === ref.current) setOpen(false); }}>
        <div className="info-pop__body">
          <div className="info-pop__head"><strong id={id}>{title}</strong><button type="button" className="info-pop__close" aria-label="Fermer" onClick={() => setOpen(false)}>×</button></div>
          <div className="info-pop__content">{children}</div>
        </div>
      </dialog>
    </>
  );
}
