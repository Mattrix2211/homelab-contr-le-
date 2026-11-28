import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  useBudgetMonth, useFinanceAccounts, useFinanceMutations, useFinanceSpaces, useFinanceStats,
  type CsvMappingInput, type ImportPreview,
} from "../api/hooks";
import { EmptyState } from "../components/EmptyState";
import { formatEuro, monthBounds, monthKey, monthLabel, parseEuro, shiftMonth } from "../lib/money";
import { useToast } from "../store/toast";
import { Overview } from "./finance/Overview";
import { Goals, Recurring, Rules, Transactions } from "./finance/Manage";

type Tab = "overview" | "accounts" | "budget" | "recurring" | "goals" | "rules" | "import";
const TABS: [Tab, string][] = [["overview", "Vue d’ensemble"], ["accounts", "Comptes"], ["budget", "Budget"], ["recurring", "Récurrents"], ["goals", "Crédits & épargne"], ["rules", "Règles"], ["import", "Import"]];
const tone = (c: number) => (c < 0 ? "var(--color-red)" : c > 0 ? "var(--color-green-tech)" : undefined);

function MonthNav({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <button className="btn btn--sm btn--ghost" aria-label="Mois précédent" onClick={() => onChange(shiftMonth(month, -1))}>‹</button>
      <span style={{ minWidth: 130, textAlign: "center", textTransform: "capitalize" }}>{monthLabel(month)}</span>
      <button className="btn btn--sm btn--ghost" aria-label="Mois suivant" onClick={() => onChange(shiftMonth(month, 1))}>›</button>
    </div>
  );
}

function BudgetView({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const [month, setMonth] = useState(monthKey(new Date()));
  const { data } = useBudgetMonth(spaceId, month);
  const m = useFinanceMutations(spaceId);
  const { push } = useToast();
  const [group, setGroup] = useState("");
  const { data: st } = useFinanceStats(spaceId, 1, month);
  const cur = st?.months[0];
  // Month-local indicators (Actual's own "to budget" also carries over every past overspend, which is misleading here).
  const budgeted = Math.abs(data?.totalBudgeted ?? 0);
  const spentInCategories = (data?.groups ?? []).flatMap((g) => g.categories).reduce((s, c) => s + Math.abs(c.spent), 0);
  const remaining = budgeted - spentInCategories;
  const unallocated = (cur?.income ?? 0) - budgeted;
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  return (
    <div className="card">
      <div className="page__header" style={{ marginBottom: 8 }}>
        <div className="section-title">Budget</div>
        <MonthNav month={month} onChange={setMonth} />
      </div>
      {data && cur && (
        <div className="stat-row" style={{ marginBottom: 16 }}>
          <div><div className="stat" style={{ color: "var(--color-green-tech)" }}>{formatEuro(cur.income)}</div><div className="stat__label">revenus du mois</div></div>
          <div><div className="stat">{formatEuro(Math.abs(data.totalBudgeted))}</div><div className="stat__label">budgété</div></div>
          <div><div className="stat" style={{ color: "var(--color-red)" }}>{formatEuro(cur.expenses)}</div><div className="stat__label">dépensé{cur.expensesUncategorized > 0 ? ` (dont ${formatEuro(cur.expensesUncategorized)} non catégorisé)` : ""}</div></div>
          <div><div className="stat" style={{ color: tone(remaining) }}>{formatEuro(remaining)}</div><div className="stat__label">reste du budget{unallocated !== 0 ? ` · ${unallocated > 0 ? "non affecté" : "sur-affecté"} ${formatEuro(Math.abs(unallocated))}` : ""}</div></div>
        </div>
      )}
      {data?.groups.map((g) => (
        <div key={g.id} style={{ marginBottom: 12 }}>
          <div className="text-tertiary" style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 4 }}>{g.name}</div>
          <div className="budget-list">
            {g.categories.map((c) => (
              <div className="budget-row" key={c.id}>
                <span className="budget-row__name">{c.name}</span>
                <label className="budget-row__cell">
                  <span className="budget-row__label">Budgété (€)</span>
                  <input
                    aria-label={`Budget ${c.name}`}
                    inputMode="decimal"
                    disabled={!canWrite}
                    value={draft[c.id] ?? (c.budgeted / 100).toString().replace(".", ",")}
                    onChange={(e) => setDraft((d) => ({ ...d, [c.id]: e.target.value }))}
                    onBlur={() => {
                      const v = draft[c.id];
                      if (v === undefined) return;
                      const cents = parseEuro(v);
                      setDraft(({ [c.id]: _drop, ...rest }) => rest);
                      if (cents === null || cents < 0) return push("error", "Montant invalide");
                      if (cents !== c.budgeted) m.setBudget.mutate({ month, categoryId: c.id, amount: cents }, { onError: fail });
                    }}
                  />
                </label>
                <span className="budget-row__cell"><span className="budget-row__label">Dépensé</span><span className="mono">{formatEuro(Math.abs(c.spent))}</span></span>
                <span className="budget-row__cell"><span className="budget-row__label">Reste</span><span className="mono" style={{ color: tone(c.balance) }}>{formatEuro(c.balance)}</span></span>
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="text-tertiary" style={{ fontSize: 12 }}>« Dépensé » inclut les dépenses non catégorisées ; soldes initiaux et virements sont exclus.</div>
      {canWrite && (
        <form
          style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}
          onSubmit={(e) => {
            e.preventDefault();
            m.createCategory.mutate({ group, name }, { onSuccess: () => setName(""), onError: fail });
          }}
        >
          <label className="field">Groupe<input required list="groups" value={group} onChange={(e) => setGroup(e.target.value)} maxLength={60} />
            <datalist id="groups">{data?.groups.map((g) => <option key={g.id} value={g.name} />)}</datalist></label>
          <label className="field">Nouvelle catégorie<input required value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></label>
          <button className="btn btn--sm btn--ghost" type="submit" style={{ alignSelf: "end" }}>Ajouter la catégorie</button>
        </form>
      )}
    </div>
  );
}

const guess = (header: string[], re: RegExp) => { const i = header.findIndex((h) => re.test(h.toLowerCase())); return i >= 0 ? i : undefined; };

function ImportView({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const { data: acc } = useFinanceAccounts(spaceId);
  const m = useFinanceMutations(spaceId);
  const { push } = useToast();
  const [csv, setCsv] = useState("");
  const [accountId, setAccountId] = useState("");
  const [head, setHead] = useState<ImportPreview | null>(null);
  const [map, setMap] = useState<CsvMappingInput>({ dateCol: 0, dateFormat: "DMY", amountMode: "single", amountCol: 2, labelCol: 1, decimal: ",", hasHeader: true });
  const [result, setResult] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const accounts = acc?.accounts ?? [];

  useEffect(() => { if (!accountId && accounts[0]) setAccountId(accounts[0].id); }, [accounts, accountId]);

  // Re-parse (server side, no write) whenever the file or the mapping changes.
  useEffect(() => {
    if (!csv) return;
    const t = setTimeout(() => m.preview.mutate({ csv, mapping: map }, { onSuccess: setPreview, onError: () => setPreview(null) }), 250);
    return () => clearTimeout(t);
  }, [csv, JSON.stringify(map)]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setCsv(text);
    setResult(null);
    m.preview.mutate({ csv: text }, {
      onSuccess: (p) => {
        setHead(p);
        const h = p.header;
        setMap((cur) => ({
          ...cur,
          dateCol: guess(h, /date/) ?? 0, labelCol: guess(h, /libell|label|descr|objet|detail|payee/) ?? 1,
          amountCol: guess(h, /montant|amount|valeur/), debitCol: guess(h, /d[ée]bit/), creditCol: guess(h, /cr[ée]dit/),
          amountMode: guess(h, /montant|amount|valeur/) === undefined && guess(h, /d[ée]bit/) !== undefined ? "split" : "single",
        }));
      },
      onError: (e) => push("error", e instanceof Error ? e.message : "Fichier illisible"),
    });
  }

  const cols = head?.header ?? [];
  const select = (label: string, value: number | undefined, key: keyof CsvMappingInput, optional = false) => (
    <label className="field">{label}
      <select value={value ?? ""} onChange={(e) => setMap({ ...map, [key]: e.target.value === "" ? undefined : Number(e.target.value) })}>
        {optional && <option value="">—</option>}
        {cols.map((c, i) => <option key={i} value={i}>{c || `Colonne ${i + 1}`}</option>)}
      </select>
    </label>
  );

  if (!canWrite) return <div className="card"><EmptyState title="Lecture seule" description="Vous n’avez pas le droit d’importer dans cet espace." /></div>;
  return (
    <div className="card">
      <div className="section-title" style={{ marginBottom: 12 }}>Importer un relevé (CSV)</div>
      {accounts.length === 0 ? (
        <EmptyState title="Créez d’abord un compte" description="L’import ajoute les lignes au compte choisi." />
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <label className="field">Compte de destination
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            </label>
            <label className="field">Fichier CSV<input type="file" accept=".csv,text/csv,text/plain" onChange={(e) => onFile(e.target.files?.[0])} /></label>
          </div>
          {head && (
            <>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                {select("Date", map.dateCol, "dateCol")}
                <label className="field">Format de date
                  <select value={map.dateFormat} onChange={(e) => setMap({ ...map, dateFormat: e.target.value as CsvMappingInput["dateFormat"] })}><option value="DMY">JJ/MM/AAAA</option><option value="YMD">AAAA-MM-JJ</option><option value="MDY">MM/JJ/AAAA</option></select>
                </label>
                {select("Libellé", map.labelCol, "labelCol")}
                <label className="field">Montants
                  <select value={map.amountMode} onChange={(e) => setMap({ ...map, amountMode: e.target.value as "single" | "split" })}><option value="single">Une colonne signée</option><option value="split">Débit / crédit séparés</option></select>
                </label>
                {map.amountMode === "single" ? select("Montant", map.amountCol, "amountCol") : (<>{select("Débit", map.debitCol, "debitCol", true)}{select("Crédit", map.creditCol, "creditCol", true)}</>)}
                <label className="field">Décimale
                  <select value={map.decimal} onChange={(e) => setMap({ ...map, decimal: e.target.value as "," | "." })}><option value=",">Virgule (12,50)</option><option value=".">Point (12.50)</option></select>
                </label>
                <label className="field" style={{ alignSelf: "end" }}><span><input type="checkbox" checked={map.hasHeader} onChange={(e) => setMap({ ...map, hasHeader: e.target.checked })} /> 1ʳᵉ ligne = en-têtes</span></label>
              </div>
              {preview?.parsed && (
                <div>
                  <div style={{ fontSize: 13, marginBottom: 6 }}>
                    <strong>{preview.parsed.ok}</strong> ligne(s) lisible(s)
                    {preview.parsed.errorCount > 0 && <span style={{ color: "var(--color-red)" }}> · {preview.parsed.errorCount} illisible(s) (ex. ligne {preview.parsed.errors[0].line})</span>}
                  </div>
                  <div className="row-list">
                    {preview.parsed.rows.map((r, i) => (
                      <div className="row" key={i}><span className="mono" style={{ width: 92, fontSize: 12 }}>{r.date}</span><span className="row__primary">{r.payee}</span><span className="mono" style={{ color: tone(r.amount) }}>{formatEuro(r.amount)}</span></div>
                    ))}
                  </div>
                </div>
              )}
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button
                  className="btn btn--primary btn--sm"
                  disabled={!preview?.parsed || preview.parsed.ok === 0 || preview.parsed.errorCount > 0 || m.importCsv.isPending}
                  onClick={() =>
                    m.importCsv.mutate({ accountId, csv, mapping: map }, {
                      onSuccess: (r) => setResult(`${r.added} ajoutée(s), ${r.duplicates} déjà présente(s) ignorée(s)`),
                      onError: (e) => push("error", e instanceof Error ? e.message : "Import impossible"),
                    })
                  }
                >
                  Importer
                </button>
                {result && <span role="status" style={{ fontSize: 13 }}>{result}</span>}
              </div>
              <p className="text-tertiary" style={{ fontSize: 12 }}>Réimporter le même fichier est sans risque : les lignes déjà présentes sont ignorées. Si une ligne est illisible, rien n’est importé.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function Finance() {
  const { data, isLoading } = useFinanceSpaces();
  const spaces = data?.spaces ?? [];
  const [spaceId, setSpaceId] = useState<string | undefined>();
  const [tab, setTab] = useState<Tab>("overview");
  const space = spaces.find((s) => s.spaceId === spaceId) ?? spaces.find((s) => s.kind === "private") ?? spaces[0];

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="page__title">Finances</div>
          <div className="page__subtitle">Comptes, budget et relevés — espaces personnel et commun</div>
        </div>
        {spaces.length > 0 && (
          <label className="field">Espace
            <select value={space?.spaceId} onChange={(e) => setSpaceId(e.target.value)}>
              {spaces.map((s) => <option key={s.spaceId} value={s.spaceId}>{s.kind === "private" ? "Personnel" : "Commun"} · {s.household}</option>)}
            </select>
          </label>
        )}
      </div>
      {!isLoading && !space && (
        <div className="card">
          <EmptyState title="Module Finances non disponible" description="Le responsable du foyer doit l’activer et vous donner accès." />
          <p style={{ textAlign: "center" }}><Link to="/foyer">Ouvrir le foyer</Link></p>
        </div>
      )}
      {space && (
        <>
          <div className="seg seg--scroll" role="tablist" aria-label="Sections">
            {TABS.map(([id, label]) => <button key={id} role="tab" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
          </div>
          {!space.canWrite && <div className="text-tertiary" style={{ fontSize: 12 }}>Lecture seule dans cet espace.</div>}
          {tab === "overview" && <Overview key={space.spaceId} spaceId={space.spaceId} />}
          {tab === "accounts" && <Transactions key={space.spaceId} spaceId={space.spaceId} canWrite={space.canWrite} />}
          {tab === "recurring" && <Recurring key={space.spaceId} spaceId={space.spaceId} canWrite={space.canWrite} />}
          {tab === "goals" && <Goals key={space.spaceId} spaceId={space.spaceId} canWrite={space.canWrite} />}
          {tab === "rules" && <Rules key={space.spaceId} spaceId={space.spaceId} canWrite={space.canWrite} />}
          {tab === "budget" && <BudgetView key={space.spaceId} spaceId={space.spaceId} canWrite={space.canWrite} />}
          {tab === "import" && <ImportView key={space.spaceId} spaceId={space.spaceId} canWrite={space.canWrite} />}
        </>
      )}
    </div>
  );
}
