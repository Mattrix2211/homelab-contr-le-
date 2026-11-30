import { useSpacesInActiveHousehold } from "../../lib/activeHousehold";
import { SpaceSelect } from "../../components/SpaceSelect";
import { useState } from "react";
import { mdiPlus } from "@mdi/js";
import { Icon, Kpi, KpiGrid, PageHeader, Switch } from "../../ds";
import { Modal } from "../../components/Modal";
import { Link } from "react-router-dom";
import { useAssetMutations, useAssetRecords, useAssetSpaces, useAssetSummary, useAssets, type Asset, type AssetKind, type AssetRecord, type AssetSpace, type AssetSummary, type DueItem } from "../../api/assets";
import { useFinanceAccounts } from "../../api/hooks";
import { ConfirmModal } from "../../components/ConfirmModal";
import { EmptyState } from "../../components/EmptyState";
import { formatDay, formatEuro } from "../../lib/money";
import { useToast } from "../../store/toast";
import { CashflowChart, ConsumptionChart, CostBreakdownChart, WeightChart } from "./charts";
import { KINDS, recordLabel } from "./config";
import { AssetForm, RecordForm } from "./forms";

const nf = (n: number, d = 1) => n.toLocaleString("fr-FR", { maximumFractionDigits: d, minimumFractionDigits: 0 });
const pct = (r: number) => `${nf(r * 100, 1)} %`;
const signed = (c: number) => (c > 0 ? "var(--color-green-tech)" : c < 0 ? "var(--color-red)" : undefined);

interface Figure { label: string; value: string; tone?: string }
function figures(kind: AssetKind, s: AssetSummary): Figure[] {
  if (kind === "vehicle") {
    return [
      { label: "kilométrage", value: s.currentKm != null ? `${nf(s.currentKm, 0)} km` : "—" },
      { label: "consommation moyenne", value: s.avgConsumptionL100 != null ? `${nf(s.avgConsumptionL100)} L/100` : "—" },
      { label: "coût au km", value: s.costPerKmCents != null ? `${(s.costPerKmCents / 100).toFixed(2).replace(".", ",")} €/km` : "—" },
      { label: "coût annuel moyen", value: s.yearlyCostCents != null ? formatEuro(s.yearlyCostCents) : "—" },
      { label: "coût total de possession", value: formatEuro(s.tcoCents ?? 0) },
    ];
  }
  if (kind === "pet") {
    const trend = s.trend === "up" ? "↗ en hausse" : s.trend === "down" ? "↘ en baisse" : s.trend === "stable" ? "→ stable" : "";
    return [
      { label: `poids${trend ? ` · ${trend}` : ""}`, value: s.latestKg != null ? `${nf(s.latestKg, 2)} kg` : "—" },
      { label: "âge", value: s.ageYears != null ? `${nf(s.ageYears)} an${s.ageYears >= 2 ? "s" : ""}` : "—" },
      { label: "vétérinaire", value: formatEuro(s.vetCents ?? 0) },
      { label: "alimentation", value: formatEuro(s.foodCents ?? 0) },
      { label: "coût total", value: formatEuro(s.totalCostCents ?? 0) },
    ];
  }
  return [
    { label: "valeur", value: s.valueCents != null ? formatEuro(s.valueCents) : "—" },
    { label: "rendement brut", value: s.grossYield != null ? pct(s.grossYield) : "—" },
    { label: "loyer mensuel", value: formatEuro(s.rentMonthlyCents ?? 0) },
    { label: "trésorerie nette / mois", value: formatEuro(s.netMonthlyCents ?? 0), tone: signed(s.netMonthlyCents ?? 0) },
    { label: "travaux", value: formatEuro(s.worksCents ?? 0) },
  ];
}

function dueTone(d: DueItem) {
  return d.overdue ? "var(--color-red)" : d.daysLeft <= 30 ? "var(--color-amber)" : undefined;
}
const dueText = (d: DueItem) => (d.overdue ? `en retard de ${-d.daysLeft} j` : d.daysLeft === 0 ? "aujourd’hui" : `dans ${d.daysLeft} j`);

function FigureRow({ kind, s }: { kind: AssetKind; s: AssetSummary }) {
  return <KpiGrid>{figures(kind, s).map((f) => <Kpi key={f.label} label={f.label} value={<span style={{ color: f.tone }}>{f.value}</span>} />)}</KpiGrid>;
}

function subtitle(a: Asset): string {
  const d = a.data ?? {};
  const bits = a.kind === "vehicle" ? [d.make, d.model, d.year, d.plate] : a.kind === "pet" ? [d.species, d.breed, d.chipId ? `puce ${d.chipId}` : ""] : [d.address];
  return bits.filter((x) => x !== undefined && x !== null && x !== "").join(" · ");
}

// ---------- liste ----------
function AssetCard({ a, onOpen }: { a: Asset; onOpen: () => void }) {
  const s = a.summary ?? {};
  const next = (s.dues ?? [])[0];
  const [hero, ...rest] = figures(a.kind, s);
  const dueCls = next ? (next.overdue ? "tone-crit" : next.daysLeft <= 30 ? "tone-warn" : "") : "";
  return (
    <button className="ds-card ds-asset" onClick={onOpen} aria-label={`Ouvrir ${a.name}`}>
      <div className="ds-asset__head"><div><strong>{a.name}</strong><span>{subtitle(a) || " "}</span></div>{a.archivedAt && <span className="ds-pill">Archivé</span>}</div>
      <div className="ds-asset__hero"><span style={{ color: hero.tone }}>{hero.value}</span><small>{hero.label}</small></div>
      <div className="ds-asset__grid">{rest.map((f) => <div key={f.label}><b style={{ color: f.tone }}>{f.value}</b><small>{f.label}</small></div>)}</div>
      {next && <span className={`ds-pill ${dueCls}`}>{recordLabel(a.kind, next.kind)} · {formatDay(next.date)} ({dueText(next)})</span>}
    </button>
  );
}

// ---------- détail ----------
function Dues({ spaceId, asset, items, canWrite }: { spaceId: string; asset: Asset; items: DueItem[]; canWrite: boolean }) {
  const m = useAssetMutations(spaceId);
  const { push } = useToast();
  if (items.length === 0) return null;
  return (
    <div className="card">
      <div className="section-title">Échéances</div>
      <div className="row-list">
        {items.map((d) => (
          <div className="row" key={d.id} style={{ flexWrap: "wrap", gap: 8 }}>
            <span className="row__primary">{recordLabel(asset.kind, d.kind)}{d.label && d.label.trim().toLowerCase() !== recordLabel(asset.kind, d.kind).trim().toLowerCase() ? <span className="text-tertiary"> · {d.label}</span> : null}</span>
            <span className="num" style={{ fontSize: 12, color: dueTone(d) }}>{formatDay(d.date)} · {dueText(d)}</span>
            {canWrite && <button className="btn btn--sm btn--ghost" aria-label={`Marquer fait : ${recordLabel(asset.kind, d.kind)}`} onClick={() => m.completeRecord.mutate({ assetId: asset.id, id: d.id }, { onSuccess: (r) => push("success", r.next ? `Fait · prochaine échéance le ${formatDay(r.next.dueDate)} ${r.next.dueDate.slice(0, 4)}` : "Fait"), onError: (e) => push("error", e instanceof Error ? e.message : "Action impossible") })}>Fait</button>}
          </div>
        ))}
      </div>
    </div>
  );
}

function RetryPost({ spaceId, assetId, rec }: { spaceId: string; assetId: string; rec: AssetRecord }) {
  const [open, setOpen] = useState(false);
  const [acc, setAcc] = useState("");
  const { data } = useFinanceAccounts(open ? spaceId : undefined);
  const m = useAssetMutations(spaceId);
  const { push } = useToast();
  if (!open) return <button className="btn btn--sm btn--ghost" onClick={() => setOpen(true)}>Finances</button>;
  return (
    <span style={{ display: "inline-flex", gap: 6 }}>
      <select aria-label="Compte Finances" value={acc} onChange={(e) => setAcc(e.target.value)}><option value="">Compte…</option>{(data?.accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      <button className="btn btn--sm btn--primary" disabled={!acc || m.postFinance.isPending} onClick={() => m.postFinance.mutate({ assetId, id: rec.id, accountId: acc }, {
        onSuccess: (r) => { push(r?.finance?.status === "posted" ? "success" : "info", r?.finance?.status === "posted" ? "Ajouté à Finances" : "Déjà enregistré dans Finances"); setOpen(false); },
        onError: (e) => push("error", e instanceof Error ? e.message : "Écriture dans Finances impossible"),
      })}>Publier</button>
    </span>
  );
}

function History({ spaceId, asset, canWrite, canPost }: { spaceId: string; asset: Asset; canWrite: boolean; canPost: boolean }) {
  const { data } = useAssetRecords(spaceId, asset.id);
  const m = useAssetMutations(spaceId);
  const { push } = useToast();
  const [filter, setFilter] = useState("");
  const [del, setDel] = useState<AssetRecord | null>(null);
  const [showAll, setShowAll] = useState(false);
  const cfg = KINDS[asset.kind];
  const all = data?.records ?? [];
  const rows = all.filter((r) => !filter || r.kind === filter).slice(0, 200);
  const detail = (r: AssetRecord) => [
    r.value != null ? `${nf(r.value, 2)} ${r.kind === "weight" ? "kg" : r.kind === "fuel" ? "L" : r.kind === "odometer" ? "km" : ""}`.trim() : "",
    r.odometerKm != null ? `${nf(r.odometerKm, 0)} km` : "", r.nextKm != null ? `prochain à ${nf(r.nextKm, 0)} km` : "", r.note,
  ].filter(Boolean).join(" · ");
  return (
    <div className="card">
      <div className="page__header" style={{ marginBottom: 8 }}>
        <div className="section-title">Historique{all.length ? ` · ${all.length}` : ""}</div>
        <label className="field" style={{ marginBottom: 0 }}><span className="sr-only">Filtrer</span>
          <select aria-label="Filtrer par type" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">Tous les types</option>{cfg.records.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
        </label>
      </div>
      {rows.length === 0 ? <EmptyState title="Aucun relevé" description={canWrite ? "Ajoutez un premier relevé ci-dessus." : undefined} /> : (
        <div className="row-list">
          {(showAll ? rows : rows.slice(0, 12)).map((r) => (
            <div className="row asset-rec" key={r.id}>
              <span className="num asset-rec__date">{formatDay(r.date)} {r.date.slice(0, 4)}</span>
              <span className="row__primary">{recordLabel(asset.kind, r.kind)}<div className="row__secondary">{detail(r)}</div></span>
              <span className="num asset-rec__amount">{r.amountCents != null ? formatEuro(r.amountCents) : ""}</span>
              <span className="asset-rec__actions">
                {r.doneAt && <span className="text-tertiary" style={{ fontSize: 11.5 }}>Fait le {formatDay(r.doneAt)}</span>}
                {r.ref && <span className="text-tertiary" style={{ fontSize: 11.5 }} title="Écrit dans Finances">Finances ✓</span>}
                {canWrite && canPost && !r.ref && !!r.amountCents && <RetryPost spaceId={spaceId} assetId={asset.id} rec={r} />}
                {canWrite && <button className="btn btn--sm btn--ghost" aria-label={`Supprimer le relevé du ${r.date}`} onClick={() => setDel(r)}>Supprimer</button>}
              </span>
            </div>
          ))}
          {!showAll && rows.length > 12 && <button className="btn btn--sm btn--ghost" style={{ margin: "8px auto 0" }} onClick={() => setShowAll(true)}>Afficher les {rows.length - 12} autres relevés</button>}
        </div>
      )}
      {del && <ConfirmModal title="Supprimer ce relevé ?" body={`${recordLabel(asset.kind, del.kind)} du ${formatDay(del.date)}${del.ref ? " (la transaction déjà écrite dans Finances n’est pas supprimée)" : ""}`} confirmLabel="Supprimer" critical
        onCancel={() => setDel(null)} onConfirm={() => m.removeRecord.mutate({ assetId: asset.id, id: del.id }, { onSuccess: () => setDel(null), onError: (e) => push("error", e instanceof Error ? e.message : "Suppression impossible") })} />}
    </div>
  );
}

function Detail({ space, asset, onBack }: { space: AssetSpace; asset: Asset; onBack: () => void }) {
  const { data } = useAssetSummary(space.spaceId, asset.id);
  const m = useAssetMutations(space.spaceId);
  const { push } = useToast();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const cur = data?.asset ?? asset;
  const s = data?.summary ?? asset.summary ?? {};
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  return (
    <>
      <div className="page__header">
        <div style={{ minWidth: 0 }}>
          <button className="btn btn--sm btn--ghost" onClick={onBack} style={{ marginBottom: 6 }}>← {KINDS[asset.kind].title}</button>
          <div className="page__title" style={{ overflowWrap: "anywhere" }}>{cur.name}{cur.archivedAt ? " (archivé)" : ""}</div>
        </div>
        {space.canWrite && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn btn--sm btn--ghost" onClick={() => setEditing((v) => !v)}>Modifier</button>
            <button className="btn btn--sm btn--ghost" onClick={() => m.update.mutate({ id: cur.id, patch: { archived: !cur.archivedAt } }, { onError: fail })}>{cur.archivedAt ? "Désarchiver" : "Archiver"}</button>
            <button className="btn btn--sm btn--ghost" onClick={() => setConfirm(true)}>Supprimer</button>
          </div>
        )}
      </div>
      {editing && <div className="card"><AssetForm kind={cur.kind} asset={cur} busy={m.update.isPending} onCancel={() => setEditing(false)} onSubmit={(name, d) => m.update.mutate({ id: cur.id, patch: { name, data: d } }, { onSuccess: () => setEditing(false), onError: fail })} /></div>}
      <div className="card"><FigureRow kind={cur.kind} s={s} /></div>
      <Dues spaceId={space.spaceId} asset={cur} items={s.dues ?? []} canWrite={space.canWrite} />
      {space.canWrite && <div className="card"><div className="section-title">Nouveau relevé</div><RecordForm spaceId={space.spaceId} asset={cur} canPostFinance={space.canPostFinance} /></div>}
      {cur.kind === "vehicle" && (
        <div className="grid grid--two">
          <div className="card"><div className="section-title">Consommation</div><ConsumptionChart s={s} /></div>
          <div className="card"><div className="section-title">Coûts par poste</div><CostBreakdownChart s={s} />{!Object.keys(s.costByKind ?? {}).length && <div className="text-tertiary" style={{ fontSize: 12.5 }}>Aucun coût enregistré.</div>}</div>
        </div>
      )}
      {cur.kind === "pet" && <div className="card"><div className="section-title">Courbe de poids</div><WeightChart s={s} /></div>}
      {cur.kind === "property" && <div className="card"><div className="section-title">Loyers et dépenses par mois</div><CashflowChart s={s} /></div>}
      <History spaceId={space.spaceId} asset={cur} canWrite={space.canWrite} canPost={space.canPostFinance} />
      {confirm && <ConfirmModal title={`Supprimer « ${cur.name} » ?`} body="L’actif et tout son historique seront définitivement supprimés. Archivez-le pour le conserver sans l’afficher." confirmLabel="Supprimer" critical
        onCancel={() => setConfirm(false)} onConfirm={() => m.remove.mutate(cur.id, { onSuccess: () => { setConfirm(false); onBack(); }, onError: fail })} />}
    </>
  );
}

// ---------- page ----------
export function AssetsModule({ kind }: { kind: AssetKind }) {
  const cfg = KINDS[kind];
  const { data, isLoading } = useAssetSpaces(kind);
  const spaces = useSpacesInActiveHousehold(data?.spaces ?? []);
  const [spaceId, setSpaceId] = useState<string | undefined>();
  const [openId, setOpenId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const space = spaces.find((s) => s.spaceId === spaceId) ?? spaces.find((s) => s.kind === "common") ?? spaces[0];
  const { data: list, isLoading: loadingList } = useAssets(space?.spaceId, kind, showArchived);
  const m = useAssetMutations(space?.spaceId ?? "");
  const { push } = useToast();
  const assets = list?.assets ?? [];
  const open = openId ? assets.find((a) => a.id === openId) : undefined;
  return (
    <div className="page">
      {!(space && open) && (
        <PageHeader title={cfg.title} actions={<>
          <SpaceSelect spaces={spaces} value={space?.spaceId} onChange={(id) => { setSpaceId(id); setOpenId(null); }} />
          {space?.canWrite && <button className="btn btn--primary btn--sm" onClick={() => setAdding(true)}><Icon path={mdiPlus} size={16} /> {cfg.addLabel}</button>}
        </>} />
      )}
      {!isLoading && !space && <div className="card"><EmptyState title={`Module ${cfg.title} non disponible`} description="Le responsable du foyer doit l’activer et vous donner accès." /><p style={{ textAlign: "center" }}><Link to="/foyer">Ouvrir le foyer</Link></p></div>}
      {space && open && <Detail key={open.id} space={space} asset={open} onBack={() => setOpenId(null)} />}
      {space && !open && (
        <>
          {!space.canWrite && <div className="text-tertiary" style={{ fontSize: 12 }}>Lecture seule dans cet espace.</div>}
          {adding && (
            <Modal title={cfg.addLabel} wide onClose={() => setAdding(false)}>
              <AssetForm kind={kind} busy={m.create.isPending} onCancel={() => setAdding(false)} onSubmit={(name, d) => m.create.mutate({ kind, name, data: d }, { onSuccess: (r) => { setAdding(false); if (r?.id) setOpenId(r.id); }, onError: (e) => push("error", e instanceof Error ? e.message : "Création impossible") })} />
            </Modal>
          )}
          {!loadingList && assets.length === 0 && <div className="ds-card"><div className="ds-empty"><strong>{cfg.emptyTitle}</strong><span>{space.canWrite ? cfg.emptyHint : "Aucun élément n’a encore été ajouté dans cet espace."}</span>{space.canWrite && <button className="btn btn--primary btn--sm" onClick={() => setAdding(true)}>{cfg.addLabel}</button>}</div></div>}
          <div className="grid grid--two">{assets.map((a) => <AssetCard key={a.id} a={a} onOpen={() => setOpenId(a.id)} />)}</div>
          <label className="ds-note" style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <Switch checked={showArchived} onChange={setShowArchived} label={`Afficher les ${cfg.plural} archivés`} /> Afficher les {cfg.plural} archivés
          </label>
        </>
      )}
    </div>
  );
}
