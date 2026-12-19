import { useMemo, useState } from "react";
import { Modal } from "../../components/Modal";
import { Chips, Icon } from "../../ds";
import { CATEGORY_LABEL, metaOf, type WidgetMeta } from "../meta";
import { useCatalog } from "../api";
import { PREVIEWS } from "./previews";
import type { Target } from "../types";

/** Widget catalogue: only what the server says this user may use, with an obviously synthetic preview. */
export function CatalogModal({ target, onPick, onClose, full }: { target: Target; onPick: (type: string) => void; onClose: () => void; full: boolean }) {
  const { data, isLoading, isError } = useCatalog(target);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string[]>([]);
  const entries = useMemo(() => (data?.widgets ?? []).map((w) => ({ w, m: metaOf(w.type) })).filter((x): x is { w: typeof x.w; m: WidgetMeta } => !!x.m), [data]);
  const cats = [...new Set(entries.map((e) => e.m.category))];
  const shown = entries.filter((e) => (cat.length === 0 || cat.includes(e.m.category)) && e.m.title.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Modal title="Ajouter un widget" onClose={onClose} wide>
      <div className="dash-catalog ds-form">
        <input type="search" aria-label="Rechercher un widget" placeholder="Rechercher" value={q} onChange={(e) => setQ(e.target.value)} />
        {cats.length > 1 && <Chips label="Catégories" multiple value={cat} onChange={setCat} options={cats.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))} />}
        {full && <div className="ds-note tone-warn" role="status">Limite atteinte : 40 widgets par tableau.</div>}
        {isLoading && <div className="ds-skel" aria-hidden="true"><i /><i /><i /></div>}
        {isError && <div role="alert" className="ds-note ds-note--crit">Catalogue indisponible.</div>}
        <ul className="dash-catalog__list" aria-label="Widgets disponibles">
          {shown.map(({ w, m }) => (
            <li key={w.type} className="dash-catalog__item">
              <div className="dash-catalog__head"><span className="widget__icon" aria-hidden="true"><Icon path={m.icon} size={18} /></span><strong>{m.title}</strong><span className="ds-pill">{CATEGORY_LABEL[m.category]}</span></div>
              <div className="dash-catalog__preview" aria-label={`Exemple de ${m.title} (données synthétiques)`}>{PREVIEWS[w.type]?.() ?? null}<span className="dash-catalog__sample">Exemple</span></div>
              <button type="button" className="btn btn--sm" disabled={full} aria-label={`Ajouter ${m.title}`} onClick={() => onPick(w.type)}>Ajouter</button>
            </li>
          ))}
          {!isLoading && shown.length === 0 && <li className="ds-note">Aucun widget ne correspond.</li>}
        </ul>
      </div>
    </Modal>
  );
}
