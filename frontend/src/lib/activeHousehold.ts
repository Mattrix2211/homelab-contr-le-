import { useMemo } from "react";
import { useHouseholds } from "../api/hooks";
import { useAppearance, useSetAppearance } from "./appearance";

// The household the pages default to. With a single household nothing changes; with several, every module list/selector starts in the
// chosen one. Purely a UI preference: access is still decided server-side per space (canAccessSpace).
export function useActiveHousehold() {
  const { data } = useHouseholds();
  const appearance = useAppearance();
  const save = useSetAppearance();
  const households = data?.households ?? [];
  const activeId = households.find((h) => h.id === appearance.activeHousehold)?.id ?? households[0]?.id;
  return { households, activeId, multiple: households.length > 1, setActive: (id: string) => save.mutate({ ...appearance, activeHousehold: id }) };
}

/** Spaces of the active household only (all of them when the user has one household or the spaces carry no household id). */
export function useSpacesInActiveHousehold<T extends { householdId?: string }>(spaces: T[]): T[] {
  const { activeId, multiple } = useActiveHousehold();
  return useMemo(() => (multiple && activeId ? spaces.filter((s) => !s.householdId || s.householdId === activeId) : spaces), [spaces, activeId, multiple]);
}
