import { useState } from "react";
import { Link } from "react-router-dom";
import { mdiChevronDown, mdiChevronUp } from "@mdi/js";
import { useDismissSetup, useSetupChecklist } from "../../api/hooks";
import { Icon, ProgressBar } from "../../ds";
import { useReportEmpty } from "../engine/WidgetState";
import type { WidgetProps } from "./types";

// Open/closed is a display preference of this device (not a business data): closed by default on a phone, where the card used to take the whole screen.
const KEY = "squale.setup.open";
const initialOpen = () => { try { const v = localStorage.getItem(KEY); if (v !== null) return v === "1"; } catch { /* storage unavailable */ } return !window.matchMedia("(max-width: 800px)").matches; };

/** Content of the "Premiers pas" card: progress, the next step, and the full list on demand. Used by the widget and by the legacy-dashboard fallback. */
export function SetupBody({ withTitle }: { withTitle?: boolean }) {
  const { data } = useSetupChecklist();
  const dismiss = useDismissSetup();
  const [open, setOpen] = useState(initialOpen);
  const toggle = () => setOpen((o) => { try { localStorage.setItem(KEY, o ? "0" : "1"); } catch { /* ignore */ } return !o; });
  if (!data?.items) return null;
  const done = data.items.filter((i) => i.done).length, next = data.items.find((i) => !i.done);
  return (
    <div className="setup">
      <div className="setup__bar">
        {withTitle && <strong className="setup__title">Premiers pas</strong>}
        <span className="num setup__count">{done}/{data.items.length}</span>
        <div className="setup__progress"><ProgressBar value={done} max={data.items.length} label="Avancement des premiers pas" /></div>
        <button type="button" className="btn btn--sm btn--ghost setup__toggle" aria-expanded={open} aria-controls="setup-steps" aria-label={open ? "Réduire" : "Détails"} onClick={toggle}><Icon path={open ? mdiChevronUp : mdiChevronDown} size={16} /><span className="setup__toggle-txt"> {open ? "Réduire" : "Détails"}</span></button>
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => dismiss.mutate()}>Masquer</button>
      </div>
      {!open && next && <div className="setup__next">Prochaine étape : <Link to={next.path}>{next.label}</Link></div>}
      {open && (
        <ul id="setup-steps" className="setup-list setup-list--cols">
          {data.items.map((i) => (
            <li key={i.id} className={i.done ? "is-done" : ""}>
              <span aria-hidden className="setup-check">{i.done ? "✓" : ""}</span>
              {i.done ? <span>{i.label}<span className="sr-only"> (fait)</span></span> : <Link to={i.path}>{i.label}</Link>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Widget: disappears by itself once every step is done or the user dismissed it ("Paramètres" brings it back). */
export function SetupChecklistWidget(_p: WidgetProps) {
  const { data } = useSetupChecklist();
  const over = !data?.items || data.dismissed || data.complete;
  useReportEmpty(over, data?.complete ? "Premiers pas terminés" : "Premiers pas masqués (Paramètres pour les retrouver)");
  return over ? null : <SetupBody />;
}

/** Only for a dashboard that has no "Premiers pas" widget (saved before it existed): the same card above the default dashboard. */
export function SetupCardFallback() {
  const { data } = useSetupChecklist();
  if (!data?.items || data.dismissed || data.complete) return null;
  return <section className="ds-card setup-card" aria-label="Premiers pas"><SetupBody withTitle /></section>;
}
