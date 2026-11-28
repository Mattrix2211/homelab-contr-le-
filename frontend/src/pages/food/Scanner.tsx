import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { lookupBarcode, useFoodLookups, useFoodMutations } from "../../api/hooks";
import { useToast } from "../../store/toast";
import { fmtAmount } from "./Stock";

type Found = { code: string; found: true; productId: number; name: string; stockAmount: number };
type Unknown = { code: string; found: false };

export function Scanner({ h, canWrite }: { h: string; canWrite: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<IScannerControls | null>(null);
  const last = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const [camera, setCamera] = useState<"off" | "starting" | "on" | "denied">("off");
  const [manual, setManual] = useState("");
  const [result, setResult] = useState<Found | Unknown | null>(null);
  const [qty, setQty] = useState("1");
  const [form, setForm] = useState({ name: "", locationId: "", unitId: "", min: "0" });
  const { data: lk } = useFoodLookups(h);
  const m = useFoodMutations(h);
  const { push } = useToast();
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");

  async function handle(code: string) {
    if (last.current.code === code && Date.now() - last.current.at < 2500) return; // same barcode seen again by the camera
    last.current = { code, at: Date.now() };
    try {
      const r = await lookupBarcode(h, code);
      setResult({ code, ...r } as Found | Unknown);
      setQty("1");
    } catch (e) { fail(e); }
  }

  async function start() {
    setCamera("starting");
    try {
      const reader = new BrowserMultiFormatReader();
      controls.current = await reader.decodeFromVideoDevice(undefined, video.current!, (res) => { if (res) void handle(res.getText()); });
      setCamera("on");
    } catch {
      setCamera("denied"); // refused permission, no camera, or a non-HTTPS page (Safari requires HTTPS)
    }
  }
  function stop() { controls.current?.stop(); controls.current = null; setCamera("off"); }
  useEffect(() => () => controls.current?.stop(), []);

  const n = Number(qty.replace(",", "."));
  const valid = Number.isFinite(n) && n > 0;
  return (
    <div className="card">
      <div className="section-title" style={{ marginBottom: 8 }}>Scanner un code-barres</div>
      <div style={{ display: "grid", gap: 12, maxWidth: 560 }}>
        <video ref={video} playsInline muted style={{ width: "100%", borderRadius: "var(--radius-md)", background: "var(--color-sidebar)", display: camera === "on" ? "block" : "none", maxHeight: 320, objectFit: "cover" }} aria-label="Aperçu de la caméra" />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {camera !== "on" ? <button className="btn btn--primary btn--sm" disabled={camera === "starting"} onClick={start}>{camera === "starting" ? "Ouverture…" : "Activer la caméra"}</button> : <button className="btn btn--ghost btn--sm" onClick={stop}>Arrêter la caméra</button>}
        </div>
        {camera === "denied" && <p style={{ fontSize: 12, color: "var(--color-amber)" }}>Caméra indisponible. Sur iPhone, autorisez la caméra pour ce site (Safari exige une connexion HTTPS). Vous pouvez saisir le code à la main.</p>}
        <form style={{ display: "flex", gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (manual.trim()) void handle(manual.trim()); }}>
          <label className="field" style={{ flex: 1 }}>Ou saisir le code<input inputMode="numeric" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="3017620422003" /></label>
          <button className="btn btn--sm btn--ghost" type="submit" style={{ alignSelf: "end" }}>Chercher</button>
        </form>

        {result?.found && (
          <div className="card" style={{ borderColor: "var(--color-green-tech)" }} role="status">
            <strong>{result.name}</strong>
            <div className="text-tertiary" style={{ fontSize: 12 }}>En stock : {fmtAmount(result.stockAmount)} · code {result.code}</div>
            {canWrite && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10, alignItems: "end" }}>
                <label className="field" style={{ width: 80 }}>Qté<input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
                <button className="btn btn--sm btn--primary" disabled={!valid} onClick={() => m.add.mutate({ productId: result.productId, amount: n }, { onSuccess: () => { push("success", `${result.name} : +${qty}`); setResult({ ...result, stockAmount: result.stockAmount + n }); }, onError: fail })}>Ajouter au stock</button>
                <button className="btn btn--sm btn--ghost" disabled={!valid} onClick={() => m.consume.mutate({ productId: result.productId, amount: n }, { onSuccess: () => { push("success", `${result.name} : −${qty}`); setResult({ ...result, stockAmount: Math.max(0, result.stockAmount - n) }); }, onError: fail })}>Consommer</button>
                <button className="btn btn--sm btn--ghost" onClick={() => m.addShopping.mutate({ productId: result.productId, amount: 1 }, { onSuccess: (r) => push("success", r.alreadyListed ? "Déjà dans les courses" : "Ajouté aux courses"), onError: fail })}>+ Courses</button>
              </div>
            )}
          </div>
        )}
        {result && !result.found && (
          <form className="card" style={{ display: "grid", gap: 8 }} onSubmit={(e) => {
            e.preventDefault();
            m.createProduct.mutate({ name: form.name, barcode: result.code, locationId: form.locationId ? Number(form.locationId) : undefined, unitId: form.unitId ? Number(form.unitId) : undefined, min: Number(form.min) || 0 },
              { onSuccess: () => { push("success", `${form.name} créé`); void handle(result.code); setForm({ name: "", locationId: "", unitId: "", min: "0" }); last.current = { code: "", at: 0 }; }, onError: fail });
          }}>
            <strong>Produit inconnu</strong>
            <div className="text-tertiary" style={{ fontSize: 12 }}>Le code {result.code} n’est pas encore dans votre stock.</div>
            {canWrite ? (
              <>
                <label className="field">Nom du produit<input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <label className="field">Emplacement<select value={form.locationId} onChange={(e) => setForm({ ...form, locationId: e.target.value })}><option value="">—</option>{lk?.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
                  <label className="field">Unité<select value={form.unitId} onChange={(e) => setForm({ ...form, unitId: e.target.value })}><option value="">—</option>{lk?.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
                  <label className="field" style={{ width: 110 }}>Seuil minimum<input inputMode="decimal" value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value })} /></label>
                </div>
                <button className="btn btn--primary btn--sm" type="submit" style={{ justifySelf: "start" }}>Créer le produit</button>
              </>
            ) : <span className="text-secondary" style={{ fontSize: 13 }}>Vous n’avez pas le droit de créer des produits.</span>}
          </form>
        )}
      </div>
    </div>
  );
}
