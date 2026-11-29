import { useEffect, useId, useRef, type ReactNode } from "react";

// Shared modal (Squale design system). Native <dialog>: focus trap, Esc, focus return and a11y come from the platform.
// Desktop: centred panel. Phone (<= 640px): bottom sheet. Use it for creations, edits and settings instead of permanent forms.
export function Modal({ title, onClose, children, actions, wide }: { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => { if (d?.open) d.close(); };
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
