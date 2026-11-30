import { useEffect, useId, useRef, type ReactNode } from "react";

// Shared modal (Squale design system). Native <dialog>: focus trap, Esc, focus return and a11y come from the platform.
// Desktop: centred panel. Phone (<= 640px): bottom sheet. Use it for creations, edits and settings instead of permanent forms.
export function Modal({ title, onClose, children, actions, wide }: { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // No close() in the cleanup: React StrictMode (dev) runs mount → cleanup → mount, and a close() there fired `onClose` and
  // immediately unmounted the dialog. A <dialog> leaves the top layer by itself when its element is removed.
  useEffect(() => {
    const d = ref.current;
    // Phone keyboard: the visual viewport shrinks (and may be offset on iOS). The dialog follows it so the action bar stays above the keyboard,
    // and the focused field is scrolled into view. CSS reads --vvh / --vvt (see styles/ds.css); without visualViewport support nothing changes.
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    const fit = () => { if (d && vv) { d.style.setProperty("--vvh", `${Math.round(vv.height)}px`); d.style.setProperty("--vvt", `${Math.round(vv.offsetTop)}px`); } };
    const onFocus = (e: FocusEvent) => { const t = e.target as HTMLElement; if (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) setTimeout(() => t.scrollIntoView({ block: "center", behavior: "smooth" }), 250); };
    if (vv) { fit(); vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit); }
    d?.addEventListener("focusin", onFocus);
    if (d && !d.open) {
      d.showModal();
      // first field of the form (not the × button): typing can start immediately
      d.querySelector<HTMLElement>("[data-autofocus], .dlg__content input:not([type=hidden]):not([type=checkbox]), .dlg__content select, .dlg__content textarea")?.focus();
    }
    return () => { if (vv) { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); } d?.removeEventListener("focusin", onFocus); };
  }, []);
  return (
    <dialog ref={ref} className={`dlg${wide ? " dlg--wide" : ""}`} aria-labelledby={id} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="dlg__body">
        <div className="dlg__head"><strong id={id}>{title}</strong><button type="button" className="info-pop__close" aria-label="Fermer" onClick={onClose}>×</button></div>
        <div className="dlg__content">{children}</div>
        {actions && <div className="dlg__actions">{actions}</div>}
      </div>
    </dialog>
  );
}
