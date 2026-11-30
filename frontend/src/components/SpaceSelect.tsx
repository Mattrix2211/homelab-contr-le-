import { mdiAccountGroupOutline, mdiLockOutline } from "@mdi/js";
import type { OrgSpace } from "../api/hooks";

// One selector for every module: the badge makes the current space unmistakable (personal = lock, common = people),
// so nobody enters private data into the shared space (or the opposite) by accident.
export function SpaceBadge({ kind }: { kind: "private" | "common" }) {
  return (
    <span className={`space-badge space-badge--${kind}`}>
      <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="currentColor"><path d={kind === "private" ? mdiLockOutline : mdiAccountGroupOutline} /></svg>
      {kind === "private" ? "Personnel" : "Commun"}
    </span>
  );
}

export function SpaceSelect({ spaces, value, onChange }: { spaces: OrgSpace[]; value: string | undefined; onChange: (id: string) => void }) {
  if (spaces.length === 0) return null;
  const cur = spaces.find((s) => s.spaceId === value) ?? spaces[0];
  // One compact line (badge + selector); with a single space there is nothing to choose, only the badge remains.
  return (
    <span className="space-select space-select--inline">
      <SpaceBadge kind={cur.kind} />
      {spaces.length > 1 && (
        <select aria-label="Espace" value={cur.spaceId} onChange={(e) => onChange(e.target.value)}>
          {spaces.map((s) => <option key={s.spaceId} value={s.spaceId}>{s.kind === "private" ? "Personnel" : "Commun"} · {s.household}</option>)}
        </select>
      )}
    </span>
  );
}
