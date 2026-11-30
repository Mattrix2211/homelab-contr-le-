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
    if (d && !d.open) {
      d.showModal();
      // first field of the form (not the × button): typing can start immediately
      d.querySelector<HTMLElement>("[data-autofocus], .dlg__content input:not([type=hidden]):not([type=checkbox]), .dlg__content select, .dlg__content textarea")?.focus();
    }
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
