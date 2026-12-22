import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

// Shared layer for every drawer, modal and palette.
//
// Why a portal: the dashboard grid (react-grid-layout) positions each widget with a CSS `transform`, and a
// `position: fixed` element inside a transformed ancestor is laid out against THAT ancestor, not the window — the panel
// was clipped by the top bar, covered by sibling cards and its scrim stopped at the widget edge. Rendering the layer in
// `document.body` removes every ancestor stacking context / transform / overflow from the equation.
//
// Where it lands: in <body>, unless the caller sits inside an OPEN native modal <dialog> (the dashboard manager, InfoButton…):
// such a dialog lives in the browser top layer and makes everything outside it inert, so a layer in <body> would be both
// hidden behind it and unclickable. Inside that dialog it is neither (the dialog is not transformed).
//
// Behaviour (one place, not one per component): scrim over the whole window, Esc and outside click close only the
// TOPMOST layer, focus moves in and is trapped, then restored to the opener, the page behind is `inert` (no click, tab or
// screen-reader reach) and the window scroll is frozen without changing its position.
type Layer = { el: HTMLElement; inBody: boolean };
const stack: Layer[] = [];
let lockCount = 0;
let savedOverflow = "";

function syncInert() {
  const root = document.getElementById("root");
  if (root) root.toggleAttribute("inert", stack.some((l) => l.inBody));   // never when a native dialog inside #root hosts the layer
  stack.forEach((l, i) => l.el.toggleAttribute("inert", i !== stack.length - 1));
}
function lockScroll() {
  if (lockCount++ === 0) { savedOverflow = document.documentElement.style.overflow; document.documentElement.style.overflow = "hidden"; }
}
function unlockScroll() {
  if (--lockCount === 0) document.documentElement.style.overflow = savedOverflow;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function ModalLayer({ onClose, children, style }: { onClose: () => void; children: ReactNode; style?: CSSProperties }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => { setHost((anchor.current?.closest("dialog[open]") as HTMLElement | null) ?? document.body); }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el || !host) return;
    const opener = document.activeElement as HTMLElement | null;
    const layer: Layer = { el, inBody: host === document.body };
    stack.push(layer);
    lockScroll();
    syncInert();
    const target = el.querySelector<HTMLElement>("[data-autofocus]") ?? el.querySelector<HTMLElement>('[role="dialog"],[role="alertdialog"]') ?? el;
    target.focus({ preventScroll: true });

    function onKey(e: KeyboardEvent) {
      if (stack[stack.length - 1] !== layer) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeRef.current(); return; }   // preventDefault: the host <dialog> must not close too
      if (e.key !== "Tab") return;
      const items = [...el!.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
      if (items.length === 0) { e.preventDefault(); return; }
      const a = items[0], z = items[items.length - 1], cur = document.activeElement;
      if (e.shiftKey && (cur === a || !el!.contains(cur))) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && (cur === z || !el!.contains(cur))) { e.preventDefault(); a.focus(); }
    }
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const i = stack.indexOf(layer);
      if (i >= 0) stack.splice(i, 1);
      unlockScroll();
      syncInert();
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [host]);

  return (
    <>
      <span ref={anchor} hidden />
      {host && createPortal(
        <div ref={ref} className="overlay" tabIndex={-1} style={style} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
          {children}
        </div>,
        host,
      )}
    </>
  );
}
