import { useActiveHousehold } from "../lib/activeHousehold";

// Only shown to people who belong to several households.
export function HouseholdSwitch() {
  const { households, activeId, multiple, setActive } = useActiveHousehold();
  if (!multiple) return null;
  return (
    <label className="household-switch">
      <span className="sr-only">Foyer actif</span>
      <select aria-label="Foyer actif" value={activeId} onChange={(e) => setActive(e.target.value)}>
        {households.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
      </select>
    </label>
  );
}
