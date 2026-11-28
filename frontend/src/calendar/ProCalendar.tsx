import { useCallback, useMemo } from "react";
import { useCalendarAccounts, fetchAgenda, type CalendarPrefs } from "../api/calendar";
import { CalendarCardPro } from "./CalendarCardPro";
import { SOURCE_LABEL, defaultSourceColor, type CalEntity } from "./shim";

// Builds the card's calendars from what the server exposes: one per enabled CalDAV calendar + one per Master Dashboard source.
export function ProCalendar({ spaceId, prefs, toolbar = true, height, view }: { spaceId: string; prefs: CalendarPrefs; toolbar?: boolean; height?: string; view?: CalendarPrefs["view"] }) {
  const { data } = useCalendarAccounts(spaceId);
  const entities = useMemo(() => {
    const out: (CalEntity & { calendarKey?: string })[] = [];
    (data?.accounts ?? []).forEach((a) => a.calendars.filter((c) => c.enabled).forEach((c, i) => {
      const key = `${a.id}|${c.url}`;
      if (prefs.hidden.includes(key)) return;
      out.push({ entityId: `calendar.md_cal_${a.id}_${i}`, name: c.name, color: prefs.sourceColors[key] ?? c.color ?? "#00b4d8", sourceKey: key, calendarKey: key });
    }));
    for (const s of ["task", "milestone", "finance", "asset", "meal", "other"]) {
      if (prefs.hidden.includes(s)) continue;
      out.push({ entityId: `calendar.md_${s}`, name: SOURCE_LABEL[s], color: prefs.sourceColors[s] ?? defaultSourceColor(s), sourceKey: s });
    }
    return out;
  }, [data, prefs.hidden, prefs.sourceColors]);
  const fetcher = useCallback((from: string, to: string) => fetchAgenda(spaceId, from, to), [spaceId]);
  return <CalendarCardPro view={view ?? prefs.view} entities={entities} fetchAgenda={fetcher} firstDay={prefs.firstDay} weekNumbers={prefs.weekNumbers} toolbar={toolbar} height={height} />;
}
