import { useMemo, useState } from "react";
import { useFoodMutations, useFoodShopping, useFoodStock, type StockItem } from "../../api/hooks";
import { EmptyState, ErrorState, Skeleton } from "../../components/EmptyState";
import { formatDay } from "../../lib/money";
import { useToast } from "../../store/toast";

export const STATUS: Record<StockItem["status"], { label: string; css: string }> = {
  overdue: { label: "Périmé", css: "offline" }, out: { label: "Épuisé", css: "offline" },
  due_soon: { label: "À consommer", css: "warning" }, low: { label: "Stock bas", css: "warning" }, ok: { label: "OK", css: "online" },
};
const FILTERS: [string, string, (s: StockItem) => boolean][] = [
  ["all", "Tout", () => true], ["soon", "À consommer", (s) => s.status === "due_soon" || s.status === "overdue"],
  ["low", "À racheter", (s) => s.status === "low" || s.status === "out"],
];
export const fmtAmount = (n: number) => (Math.round(n * 100) / 100).toString().replace(".", ",");

function Row({ h, item, canWrite }: { h: string; item: StockItem; canWrite: boolean }) {
  const m = useFoodMutations(h);
  const { data: shop } = useFoodShopping(h);
  const { push } = useToast();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState("1");
  const [bb, setBb] = useState("");
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const n = Number(qty.replace(",", "."));
  const valid = Number.isFinite(n) && n > 0;
  const listed = shop?.items.some((s) => s.productId === item.productId && !s.done);
  const st = STATUS[item.status];
  return (
    <div className="row stock-row">
      <span className="row__primary stock-row__name">
        {item.name}
        <div className="row__secondary">{item.location || "—"}{item.bestBefore ? ` · à consommer avant le ${formatDay(item.bestBefore)}` : ""}</div>
      </span>
      <span className={`status-badge status-badge--${st.css}`}><span className="status-badge__dot" />{st.label}</span>
      <span className="num stock-row__qty">{fmtAmount(item.amount)} {item.unit}</span>
      {canWrite && <button className="btn btn--sm btn--ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Fermer" : "Gérer"}</button>}
      {open && (
        <div className="stock-row__edit">
          <label className="field" style={{ width: 90 }}>Quantité<input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
          <label className="field">Date limite (ajout)<input type="date" value={bb} onChange={(e) => setBb(e.target.value)} /></label>
          <button className="btn btn--sm btn--primary" disabled={!valid || m.consume.isPending} onClick={() => m.consume.mutate({ productId: item.productId, amount: n }, { onSuccess: () => push("success", `${item.name} : −${qty}`), onError: fail })}>Consommer</button>
          <button className="btn btn--sm btn--ghost" disabled={!valid || m.add.isPending} onClick={() => m.add.mutate({ productId: item.productId, amount: n, bestBefore: bb || undefined }, { onSuccess: () => push("success", `${item.name} : +${qty}`), onError: fail })}>Ajouter</button>
          <button className="btn btn--sm btn--ghost" disabled={!valid || m.consume.isPending} onClick={() => m.consume.mutate({ productId: item.productId, amount: n, spoiled: true }, { onSuccess: () => push("success", "Marqué comme jeté"), onError: fail })}>Jeté</button>
          <button className="btn btn--sm btn--ghost" disabled={!!listed} onClick={() => m.addShopping.mutate({ productId: item.productId, amount: 1 }, { onSuccess: () => push("success", "Ajouté aux courses"), onError: fail })}>{listed ? "Déjà dans les courses" : "+ Courses"}</button>
        </div>
      )}
    </div>
  );
}

export function Stock({ h, canWrite }: { h: string; canWrite: boolean }) {
  const { data, isLoading, isError, refetch } = useFoodStock(h);
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const items = useMemo(() => {
    const f = FILTERS.find((x) => x[0] === filter)![2];
    return (data?.items ?? []).filter(f).filter((i) => i.name.toLowerCase().includes(q.toLowerCase()));
  }, [data, filter, q]);
  const counts = { soon: data?.items.filter((i) => i.status === "due_soon" || i.status === "overdue").length ?? 0, low: data?.items.filter((i) => i.status === "low" || i.status === "out").length ?? 0 };
  return (
    <div className="card">
      <div className="page__header" style={{ marginBottom: 8 }}>
        <div className="section-title">Stock · {data?.items.length ?? 0} produits</div>
        <div className="seg" role="group" aria-label="Filtre">
          {FILTERS.map(([id, label]) => <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}{id === "soon" && counts.soon ? ` (${counts.soon})` : id === "low" && counts.low ? ` (${counts.low})` : ""}</button>)}
        </div>
      </div>
      <label className="field" style={{ marginBottom: 12 }}>Rechercher<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Produit…" /></label>
      {isLoading ? <Skeleton rows={6} /> : isError ? <ErrorState onRetry={() => refetch()} /> : items.length === 0 ? <EmptyState title="Aucun produit" description="Ajustez le filtre, ou ajoutez des produits via le scanner ou la réception des courses." /> : (
        <div className="row-list">{items.map((i) => <Row key={i.productId} h={h} item={i} canWrite={canWrite} />)}</div>
      )}
    </div>
  );
}
