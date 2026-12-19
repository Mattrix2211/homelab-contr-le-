import { Link } from "react-router-dom";
import { useSpacesInActiveHousehold } from "../../lib/activeHousehold";
import { useOrgOverview, useOrgSpaces, useOrgTasks } from "../../api/hooks";
import { useCalendarPrefs, DEFAULT_CALENDAR_PREFS } from "../../api/calendar";
import { ProCalendar } from "../../calendar/ProCalendar";
import { formatDay } from "../../lib/money";
import { Kpi, KpiGrid } from "../../ds";
import { useReportEmpty } from "../engine/WidgetState";
import { num, type WidgetProps } from "./types";

const More = ({ to, children }: { to: string; children: string }) => <Link className="ds-more" to={to}>{children}</Link>;
const Cta = () => <div className="ds-note">Module Organisation non activé. <Link to="/foyer">Ouvrir le foyer</Link></div>;

export function Tasks({ settings, format }: WidgetProps) {
  const { data: sp, isLoading } = useOrgSpaces();
  const list = useSpacesInActiveHousehold(sp?.spaces ?? []);
  const space = list.find((s) => s.kind === "common") ?? list[0];
  const { data: ov } = useOrgOverview(space?.spaceId);
  const { data } = useOrgTasks(space?.spaceId);
  useReportEmpty(!space && !isLoading, "Organisation non activée");
  if (!space) return isLoading ? null : <Cta />;
  const next = (data?.tasks ?? []).slice(0, format === "compact" ? 0 : num(settings.limit, format === "detail" ? 8 : 4));
  return (
    <>
      <KpiGrid cols={3} compact={format === "compact"}>
        <Kpi label="En retard" value={ov?.overdue ?? 0} tone={ov?.overdue ? "crit" : "muted"} />
        <Kpi label="Aujourd’hui" value={ov?.today ?? 0} tone={ov?.today ? "warn" : "muted"} />
        <Kpi label="7 prochains jours" value={ov?.next7 ?? 0} />
      </KpiGrid>
      {next.length > 0 && <div className="ds-list" style={{ marginTop: 10 }}>{next.map((t) => <div className="ds-item" key={t.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}><span className="ds-item__title">{t.title}</span>{t.dueDate && <span className="ds-pill">{formatDay(t.dueDate)}</span>}</div>)}</div>}
      <More to="/organisation">Ouvrir les tâches</More>
    </>
  );
}

// Same component as the Calendar page (agenda view, no toolbar): honours the user's calendar preferences and the server's permissions.
export function CalendarWidget(_p: WidgetProps) {
  const { data: sp, isLoading } = useOrgSpaces();
  const { data: prefs } = useCalendarPrefs();
  const list = useSpacesInActiveHousehold(sp?.spaces ?? []);
  const space = list.find((s) => s.kind === "common") ?? list[0];
  useReportEmpty(!space && !isLoading, "Organisation non activée");
  if (!space) return isLoading ? null : <Cta />;
  return (
    <>
      <div style={{ height: "calc(100% - 30px)", minHeight: 160 }}><ProCalendar spaceId={space.spaceId} prefs={prefs ?? DEFAULT_CALENDAR_PREFS} view="list" toolbar={false} height="100%" /></div>
      <More to="/calendrier">Ouvrir le calendrier</More>
    </>
  );
}
