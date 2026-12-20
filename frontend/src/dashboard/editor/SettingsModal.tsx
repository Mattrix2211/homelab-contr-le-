import { useState } from "react";
import { FormDialog, Field, Segmented, Switch } from "../../ds";
import { useHosts, useServices } from "../../api/hooks";
import { EMPTY_LABEL, FORMAT_LABEL, metaOf, DEFAULT_EMPTY } from "../meta";
import type { DashboardItem, Device, EmptyPolicy, Format } from "../types";

export interface WidgetEdit { settings: Record<string, unknown>; format: Format; empty: EmptyPolicy }

/** Settings form generated from the type's declarative fields (segments, switches, resource pickers): no code, no YAML. */
export function SettingsModal({ item, format: initialFormat, device, onSave, onClose }: { item: DashboardItem; format: Format; device: Device; onSave: (e: WidgetEdit) => void; onClose: () => void }) {
  const meta = metaOf(item.type)!;
  const { data: hosts } = useHosts();
  const { data: services } = useServices();
  const [settings, setSettings] = useState<Record<string, unknown>>(item.settings);
  const [format, setFormat] = useState<Format>(initialFormat);
  const [empty, setEmpty] = useState<EmptyPolicy>(item.empty ?? DEFAULT_EMPTY[item.type] ?? "show");
  const set = (k: string, v: unknown) => setSettings((s) => ({ ...s, [k]: v }));
  const needsHost = meta.settings.some((f) => f.kind === "host");
  return (
    <FormDialog title={`Réglages · ${meta.title}`} onClose={onClose} onSubmit={() => { onSave({ settings, format, empty }); onClose(); }} disabled={needsHost && !settings.hostId}>
      <Field label={device === "mobile" ? "Format sur téléphone" : "Format"} group>
        <Segmented label="Format" value={format} onChange={setFormat} options={(["compact", "standard", "detail"] as const).map((f) => ({ value: f, label: FORMAT_LABEL[f] }))} />
      </Field>
      {meta.settings.map((f) => {
        if (f.kind === "segment") return <Field key={f.key} label={f.label} group><Segmented label={f.label} value={(settings[f.key] as string) ?? f.default} onChange={(v) => set(f.key, v)} options={f.options} /></Field>;
        if (f.kind === "switch") return <Field key={f.key} label={f.label} group><Switch label={f.label} checked={!!settings[f.key]} onChange={(v) => set(f.key, v)} /></Field>;
        if (f.kind === "count") return <Field key={f.key} label={f.label}><input type="number" min={f.min} max={f.max} value={(settings[f.key] as number) ?? f.default} onChange={(e) => set(f.key, Math.min(f.max, Math.max(f.min, Math.round(Number(e.target.value) || f.default))))} /></Field>;
        if (f.kind === "service") return (
          <Field key={f.key} label={f.label}>
            <select value={(settings[f.key] as string) ?? ""} onChange={(e) => set(f.key, e.target.value || undefined)}>
              <option value="">{f.optional ? "Aucun" : "Choisir…"}</option>
              {(services?.services ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </Field>
        );
        return (
          <Field key={f.key} label={f.label}>
            <select value={(settings[f.key] as string) ?? ""} onChange={(e) => set(f.key, e.target.value || undefined)}>
              <option value="">Choisir…</option>
              {(hosts?.hosts ?? []).map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </Field>
        );
      })}
      <Field label="Si le widget est vide" group>
        <Segmented label="Si le widget est vide" value={empty} onChange={setEmpty} options={(["show", "reduce", "hide"] as const).map((p) => ({ value: p, label: EMPTY_LABEL[p] }))} />
      </Field>
    </FormDialog>
  );
}
