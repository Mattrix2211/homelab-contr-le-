import { Modal } from "./Modal";
import { Switch } from "../ds";
import { InfoButton } from "./InfoButton";
import { useState } from "react";
import { useIntegrationSettings, useRotateSecrets, useSaveIntegration, useTestIntegration } from "../api/hooks";
import type { IntegrationState } from "../api/types";
import { StatusBadge } from "./StatusBadge";
import { useToast } from "../store/toast";

function IntegrationCard({ item }: { item: IntegrationState }) {
  const save = useSaveIntegration();
  const test = useTestIntegration();
  const { push } = useToast();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [clear, setClear] = useState<Record<string, boolean>>({});

  const current = (k: string) => (k in values ? values[k] : (item.fields.find((f) => f.key === k)?.value ?? ""));

  async function submit(enabled?: boolean) {
    const secretPayload: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(secrets)) if (v) secretPayload[k] = v;
    for (const [k, c] of Object.entries(clear)) if (c) secretPayload[k] = null;
    try {
      await save.mutateAsync({
        id: item.id,
        enabled,
        config: values as Record<string, string | boolean>,
        secrets: secretPayload,
      });
      setValues({});
      setSecrets({});
      setClear({});
      push("success", `${item.label} enregistré`);
      return true;
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Enregistrement impossible");
      return false;
    }
  }

  async function runTest() {
    try {
      const r = await test.mutateAsync(item.id);
      push(r.ok ? "success" : "error", `${item.label} : ${r.message}`);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Test impossible");
    }
  }

  const status = item.lastTest ? (item.lastTest.ok ? "online" : "offline") : "unknown";
  const label = !item.enabled ? "Désactivée" : item.lastTest ? (item.lastTest.ok ? "Connexion vérifiée" : "Échec du test") : "Jamais testée";

  return (
    <div className="row" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <strong style={{ fontFamily: "var(--font-display)" }}>{item.label}</strong>
        <StatusBadge status={item.enabled ? status : "unknown"} label={label} />
        <span style={{ marginLeft: "auto", display: "flex", gap: 10, alignItems: "center" }}>
          <button className="btn btn--sm btn--ghost" onClick={() => setOpen(true)} aria-haspopup="dialog">Configurer</button>
          <Switch checked={item.enabled} onChange={(v) => submit(v)} label={`${item.enabled ? "Désactiver" : "Activer"} ${item.label}`} />
        </span>
      </div>
      {item.lastTest?.message && <div className="text-tertiary" style={{ fontSize: 12 }}>{item.lastTest.message}</div>}
      {open && (
        <Modal title={`Configurer ${item.label}`} wide onClose={() => setOpen(false)}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (await submit()) await runTest();
          }}
          style={{ display: "grid", gap: 10 }}
        >
          <div className="text-tertiary" style={{ fontSize: 12 }}>{item.description}</div>
          {item.fields.map((f) => (
            <label key={f.key} style={{ display: "grid", gap: 4, fontSize: 13 }}>
              <span>{f.label}{f.required ? " *" : ""}</span>
              {f.kind === "bool" ? (
                <input type="checkbox" checked={current(f.key) === true} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.checked }))} />
              ) : f.kind === "select" ? (
                <select name={`${item.id}-${f.key}`} value={String(current(f.key) ?? f.options?.[0]?.value ?? "")} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}>
                  {(f.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : f.kind === "secret" ? (
                <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    type="password"
                    name={`${item.id}-${f.key}`}
                    autoComplete="new-password"
                    placeholder={f.secretSet ? "•••••• enregistré (laisser vide pour conserver)" : "Non défini"}
                    value={secrets[f.key] ?? ""}
                    onChange={(e) => setSecrets((s) => ({ ...s, [f.key]: e.target.value }))}
                    style={{ flex: 1 }}
                  />
                  {f.secretSet && (
                    <label style={{ fontSize: 12 }}>
                      <input type="checkbox" checked={!!clear[f.key]} onChange={(e) => setClear((c) => ({ ...c, [f.key]: e.target.checked }))} /> Effacer
                    </label>
                  )}
                </span>
              ) : (
                <input
                  type={f.kind === "url" ? "url" : "text"}
                  name={`${item.id}-${f.key}`}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={f.kind === "url" ? "http://adresse:port" : undefined}
                  value={String(current(f.key) ?? "")}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              )}
              {f.help && <span className="text-tertiary" style={{ fontSize: 11 }}>{f.help}</span>}
            </label>
          ))}
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn btn--sm btn--primary" type="submit" disabled={save.isPending || test.isPending}>
              Enregistrer et tester
            </button>
            <button className="btn btn--sm btn--ghost" type="button" onClick={runTest} disabled={test.isPending}>
              Tester seulement
            </button>
          </div>
        </form>
        </Modal>
      )}
    </div>
  );
}

export function IntegrationsPanel() {
  const { data } = useIntegrationSettings(true);
  const rotate = useRotateSecrets();
  const { push } = useToast();
  return (
    <div className="card">
      <div className="page__header" style={{ marginBottom: 12 }}>
        <div className="section-title">Intégrations<InfoButton title="Secrets et priorité">Les secrets sont chiffrés sur le serveur et ne sont jamais renvoyés à l’interface. Les valeurs saisies ici l’emportent sur le fichier <code className="mono">.env</code>.</InfoButton></div>
        <button
          className="btn btn--sm btn--ghost"
          disabled={rotate.isPending}
          onClick={async () => {
            try {
              const r = await rotate.mutateAsync();
              push("success", `Clé de chiffrement renouvelée (${r.reencrypted} secret(s) rechiffré(s))`);
            } catch (err) {
              push("error", err instanceof Error ? err.message : "Rotation impossible");
            }
          }}
        >
          Renouveler la clé de chiffrement
        </button>
      </div>
      <div className="row-list">{data?.integrations.map((i) => <IntegrationCard key={i.id} item={i} />)}</div>
    </div>
  );
}
