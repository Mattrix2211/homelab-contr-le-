import { useMemo, useState } from "react";
import { mdiAccountGroupOutline, mdiLockOutline } from "@mdi/js";
import { useSetSpaceChoice, useSpaceChoice, type SpaceChoiceValue, type SpaceKind } from "../api/hooks";
import { Segmented } from "./controls";
import { Icon } from "./controls";

// One space selector for every module (PO decision): a segmented switch Personnel / Commun — no drop-down, no redundant badge.
// The choice is remembered per user AND per module. It is a UI convenience only: it opens nothing the server would refuse.
// Finances will add a third position "Global" (future consolidated view, only for authorised users): the type already carries it,
// nothing is rendered for it until that view exists.
interface SpaceLike { spaceId: string; kind: SpaceKind; household?: string; householdId?: string }

/** Chooses the active space of a module: saved choice (per user + module) → default kind → first available. */
export function useSpacePick<S extends SpaceLike>(module: string, spaces: S[], defaultKind: SpaceKind): { space: S | undefined; setSpaceId: (id: string) => void } {
  const { data } = useSpaceChoice();
  const save = useSetSpaceChoice();
  const [picked, setPicked] = useState<string | undefined>();
  const saved = data?.choice?.[module];
  const space = useMemo(() => {
    const byId = spaces.find((s) => s.spaceId === picked);
    if (byId) return byId;
    const kind = saved === "private" || saved === "common" ? saved : defaultKind;
    return spaces.find((s) => s.kind === kind) ?? spaces.find((s) => s.kind === defaultKind) ?? spaces[0];
  }, [spaces, picked, saved, defaultKind]);
  const setSpaceId = (id: string) => {
    setPicked(id);
    const s = spaces.find((x) => x.spaceId === id);
    if (s && s.kind !== saved) save.mutate({ module, value: s.kind as SpaceChoiceValue });
  };
  return { space, setSpaceId };
}

const LABEL: Record<SpaceKind, string> = { private: "Personnel", common: "Commun" };
const ICON: Record<SpaceKind, string> = { private: mdiLockOutline, common: mdiAccountGroupOutline };
const opt = (s: SpaceLike) => ({ value: s.spaceId, label: <span className="ds-spaceopt"><Icon path={ICON[s.kind]} size={15} />{LABEL[s.kind]}</span> });

export function SpaceSwitch({ spaces, value, onChange }: { spaces: SpaceLike[]; value: string | undefined; onChange: (id: string) => void }) {
  if (spaces.length === 0) return null;
  const kinds = new Set(spaces.map((s) => s.kind));
  const wide = spaces.length > 2 || kinds.size < spaces.length;   // two spaces of the same kind cannot be told apart by a Personnel / Commun switch
  const cur = spaces.find((s) => s.spaceId === value) ?? spaces[0];
  // The usual case: exactly one personal and one common space → two clearly identifiable positions.
  if (!wide) return <Segmented label="Espace" value={cur.spaceId} onChange={onChange} options={[...spaces].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "private" ? -1 : 1)).map(opt)} />;   // always Personnel then Commun
  // Several households of the same kind: a compact, explicit selector (kind + household name).
  return (
    <select className="ds-spaceselect" aria-label="Espace" value={cur.spaceId} onChange={(e) => onChange(e.target.value)}>
      {spaces.map((s) => <option key={s.spaceId} value={s.spaceId}>{LABEL[s.kind]}{s.household ? ` · ${s.household}` : ""}</option>)}
    </select>
  );
}
