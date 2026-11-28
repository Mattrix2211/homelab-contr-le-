import { useRef, useState } from "react";
import { useFinanceAccounts, useFinanceCategories } from "../../api/hooks";
import { useAssetMutations, type Asset, type AssetKind } from "../../api/assets";
import { formatEuro, parseEuro } from "../../lib/money";
import { useToast } from "../../store/toast";
import { KINDS, type DataField } from "./config";

const today = () => new Date().toISOString().slice(0, 10);
const uuid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));
const num = (s: string) => (s.trim() === "" ? null : Number(s.trim().replace(",", ".")));
const asText = (v: unknown) => (v == null ? "" : String(v));

// ---------- bien / animal / véhicule ----------
function toInput(f: DataField, v: unknown) {
  if (f.type === "euro") return typeof v === "number" ? (v / 100).toFixed(2).replace(".", ",") : "";
  return asText(v);
}
export function AssetForm({ kind, asset, busy, onSubmit, onCancel }: { kind: AssetKind; asset?: Asset; busy?: boolean; onSubmit: (name: string, data: Record<string, unknown>) => void; onCancel?: () => void }) {
  const cfg = KINDS[kind];
  const [name, setName] = useState(asset?.name ?? "");
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(cfg.dataFields.map((f) => [f.key, toInput(f, asset?.data?.[f.key])])));
  const { push } = useToast();
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const data: Record<string, unknown> = {};
    for (const f of cfg.dataFields) {
      const raw = (vals[f.key] ?? "").trim();
      if (!raw) continue;
      if (f.type === "euro") { const c = parseEuro(raw); if (c === null || c < 0) return push("error", `${f.label} : montant invalide`); data[f.key] = c; }
      else if (f.type === "year" || f.type === "number") { const n = Number(raw); if (!Number.isInteger(n)) return push("error", `${f.label} : nombre invalide`); data[f.key] = n; }
      else data[f.key] = raw;
    }
    onSubmit(name.trim(), data);
  }
  return (
    <form onSubmit={submit} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
      <label className="field" style={{ flex: "1 1 180px" }}>{cfg.nameLabel}<input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
      {cfg.dataFields.map((f) => (
        <label className="field" key={f.key} style={{ flex: "1 1 140px" }}>{f.label}
          <input required={f.required} list={f.list ? `dl-${f.key}` : undefined} maxLength={f.type === "text" ? 200 : undefined} type={f.type === "date" ? "date" : "text"}
            inputMode={f.type === "euro" ? "decimal" : f.type === "year" ? "numeric" : undefined} value={vals[f.key] ?? ""} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
          {f.list && <datalist id={`dl-${f.key}`}>{f.list.map((o) => <option key={o} value={o} />)}</datalist>}
        </label>
      ))}
      <div style={{ display: "flex", gap: 8, marginBottom: "var(--space-4)" }}>
        <button className="btn btn--sm btn--primary" type="submit" disabled={busy}>{asset ? "Enregistrer" : "Ajouter"}</button>
        {onCancel && <button className="btn btn--sm btn--ghost" type="button" onClick={onCancel}>Annuler</button>}
      </div>
    </form>
  );
}

// ---------- relevés ----------
export function RecordForm({ spaceId, asset, canPostFinance }: { spaceId: string; asset: Asset; canPostFinance: boolean }) {
  const cfg = KINDS[asset.kind];
  const m = useAssetMutations(spaceId);
  const { push } = useToast();
  const clientId = useRef(uuid());
  const [kind, setKind] = useState(cfg.records[0].id);
  const def = cfg.records.find((r) => r.id === kind) ?? cfg.records[0];
  const blank = { date: today(), amount: "", value: "", note: "", due: "", renew: "", odo: "", nextKm: "" };
  const [f, setF] = useState(blank);
  const [post, setPost] = useState(false);
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  // les comptes ne sont demandés que si l'utilisateur veut publier dans Finances
  const { data: acc } = useFinanceAccounts(post ? spaceId : undefined);
  const { data: cats } = useFinanceCategories(post ? spaceId : undefined);
  const accounts = acc?.accounts ?? [];
  const categories = (cats?.groups ?? []).filter((g) => !g.isIncome).flatMap((g) => g.categories ?? []);
  const canPost = canPostFinance && !!def.amount;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = f.amount.trim() ? parseEuro(f.amount) : null;
    if (f.amount.trim() && (amountCents === null || amountCents < 0)) return push("error", "Montant invalide");
    if (def.amount === "required" && amountCents === null) return push("error", "Le montant est obligatoire");
    const value = def.value ? num(f.value) : null;
    if (def.value && (value === null || !Number.isFinite(value) || value <= 0)) return push("error", `${def.value.label} : valeur invalide`);
    const odometerKm = def.odometer ? num(f.odo) : null;
    const nextKm = def.nextKm ? num(f.nextKm) : null;
    if ([odometerKm, nextKm].some((x) => x !== null && !Number.isFinite(x))) return push("error", "Kilométrage invalide");
    if (post && (!accountId || !amountCents)) return push("error", "Choisissez un compte et un montant pour l’enregistrement dans Finances");
    m.addRecord.mutate({
      assetId: asset.id,
      record: {
        clientId: clientId.current, kind, date: f.date, amountCents: def.amount ? amountCents : null, value: def.value ? value : null, note: f.note.trim(),
        dueDate: def.due && f.due ? f.due : null, renewMonths: def.due && f.due && f.renew ? Number(f.renew) : null, odometerKm, nextKm, ...(post && canPost ? { postToFinance: { accountId, categoryId: categoryId || null } } : {}),
      },
    }, {
      onSuccess: (r) => {
        const st = r?.finance?.status;
        if (st === "failed") push("error", "Relevé enregistré, mais l’écriture dans Finances a échoué : réessayez depuis l’historique");
        else if (st === "posted") push("success", "Relevé enregistré et ajouté à Finances");
        else push("success", "Relevé enregistré");
        clientId.current = uuid();
        setF({ ...blank, date: f.date });
        setPost(false);
      },
      onError: (e) => push("error", e instanceof Error ? e.message : "Enregistrement impossible"),
    });
  }
  return (
    <form onSubmit={submit} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
      <label className="field">Type<select value={kind} onChange={(e) => { setKind(e.target.value); setF({ ...blank, date: f.date }); }}>{cfg.records.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></label>
      <label className="field">Date<input type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
      {def.value && <label className="field" style={{ width: 130 }}>{def.value.label}<input required inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></label>}
      {def.amount && <label className="field" style={{ width: 130 }}>{def.amountLabel ?? "Montant (€)"}<input required={def.amount === "required"} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>}
      {def.odometer && <label className="field" style={{ width: 130 }}>Km au compteur<input inputMode="numeric" value={f.odo} onChange={(e) => setF({ ...f, odo: e.target.value })} /></label>}
      {def.nextKm && <label className="field" style={{ width: 130 }}>Prochain à (km)<input inputMode="numeric" value={f.nextKm} onChange={(e) => setF({ ...f, nextKm: e.target.value })} /></label>}
      {def.due && <label className="field">{def.due}<input type="date" value={f.due} min={f.date} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>}
      {def.due && f.due && <label className="field" style={{ width: 150 }}>Renouveler<select value={f.renew} onChange={(e) => setF({ ...f, renew: e.target.value })}><option value="">Jamais</option><option value="6">Tous les 6 mois</option><option value="12">Tous les ans</option><option value="24">Tous les 2 ans</option><option value="36">Tous les 3 ans</option></select></label>}
      <label className="field" style={{ flex: "1 1 180px" }}>Note<input maxLength={500} placeholder={def.notePlaceholder} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      {canPost && (
        <div className="asset-post">
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
            <input type="checkbox" checked={post} onChange={(e) => setPost(e.target.checked)} />
            {kind === "rent" ? "Enregistrer aussi dans Finances (revenu)" : "Enregistrer aussi dans Finances (dépense)"}
          </label>
          {post && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <label className="field">Compte<select required value={accountId} onChange={(e) => setAccountId(e.target.value)}><option value="">—</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({formatEuro(a.balance)})</option>)}</select></label>
              {kind !== "rent" && <label className="field">Catégorie<select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}><option value="">Non catégorisé</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
            </div>
          )}
        </div>
      )}
      <button className="btn btn--sm btn--primary" type="submit" disabled={m.addRecord.isPending} style={{ marginBottom: "var(--space-4)" }}>Ajouter</button>
    </form>
  );
}
