import { useEffect, useMemo, useRef, useState } from "react";
import { registerHaElements } from "./haElements";
import { createHass, type CalEntity, type ShimOptions } from "./shim";
import type { AgendaItem } from "../api/calendar";
import { resolveTheme, useAppearance } from "../lib/appearance";

export type CalView = "list" | "column" | "grid" | "month";
export interface CalendarCardProProps {
  view: CalView;
  entities: (CalEntity & { calendarKey?: string })[];
  fetchAgenda: (from: string, to: string) => Promise<AgendaItem[]>;
  firstDay?: "monday" | "sunday" | "system";
  weekNumbers?: boolean;
  toolbar?: boolean;
  daysToShow?: number;
  height?: string;
  prefix?: string;
  onFailure?: () => void;
}

// The component caches fetched events in localStorage (`cache_data_*`, up to 24 h). Those are private household data:
// they must not outlive the page nor leak to another account of the same browser, so the cache is purged on mount,
// unmount and page hide. (Entity ids are also scoped per user+space, see ProCalendar.)
export function purgeCardCache() {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith("cache_data_")) localStorage.removeItem(k); } catch { /* storage unavailable */ }
}

// Past multi-day banners are dimmed to 60 % upstream (light theme: ~3:1 on the tint, found by the axe sweep, present before B3-02); 0.82 keeps the cue at >= 4.5:1.
// Multi-day banner titles are drawn in the source colour on a tint of that colour (e.g. green on dark green: 4.2:1): use the text colour instead.
// Adaptation applied INSIDE the component's shadow root (no fork): the upstream dims days of other months to 45 % opacity, which
// drops them to ~2.9:1 while they stay clickable (WCAG 1.4.3 exempts only inactive elements). 0.62 keeps the cue and reaches >= 4.5:1.
const SHADOW_FIXES = ".grid-banner-title, .grid-banner-time { color: var(--primary-text-color) !important; } .grid-banner.past-event .grid-banner-title, .grid-banner.past-event .grid-banner-time { opacity: 0.82 !important; } .month-narrow .month-day.other-month > *, .month-day.other-month + .month-date, .month-day.other-month > .month-date { opacity: 0.62 !important; } .month-day.other-month + .month-date .day, .month-day.other-month + .month-date .month-date-month, .month-day.other-month > .month-date .day, .month-day.other-month > .month-date .month-date-month { color: var(--primary-text-color) !important; }";
function patchShadow(host: HTMLElement) {
  const root = host.shadowRoot;
  if (root && !root.querySelector("style[data-md-fixes]")) {
    const st = document.createElement("style"); st.dataset.mdFixes = "1"; st.textContent = SHADOW_FIXES; root.appendChild(st);
  }
}

let loading: Promise<void> | null = null;
// The bundle is a static file of the app (public/vendor/calendar-card-pro); loaded once, on demand.
export function loadCalendarCardPro(): Promise<void> {
  registerHaElements();
  loading ??= new Promise<void>((resolve, reject) => {
    if (customElements.get("calendar-card-pro")) return resolve();
    const s = document.createElement("script");
    s.type = "module";
    s.src = `${import.meta.env.BASE_URL}vendor/calendar-card-pro/calendar-card-pro.js`;
    s.onerror = () => { loading = null; reject(new Error("calendar_card_pro_load_failed")); };
    document.head.appendChild(s);
    customElements.whenDefined("calendar-card-pro").then(() => resolve());
  });
  return loading;
}

// Master Design System tokens exposed under the names the component reads (it themes itself from CSS variables).
const THEME_VARS: Record<string, string> = {
  "--primary-color": "var(--accent)", "--primary-text-color": "var(--color-text-primary)", "--secondary-text-color": "var(--color-text-secondary)",
  "--text-primary-color": "var(--color-on-accent)", "--divider-color": "var(--color-border)", "--card-background-color": "var(--color-surface)",
  "--ha-card-background": "var(--color-surface)", "--primary-background-color": "var(--color-background)", "--secondary-background-color": "var(--color-hover)",
  "--error-color": "var(--color-red)", "--ha-card-border-radius": "var(--radius-lg)", "--ha-card-box-shadow": "none",
  "--calendar-card-color-day": "var(--color-text-secondary)", "--calendar-card-color-weekday": "var(--color-text-secondary)", "--calendar-card-color-month": "var(--color-text-secondary)",
  "--calendar-card-past-event-opacity": "0.9",
  "--calendar-card-color-event": "var(--color-text-primary)",
  "--ha-font-weight-normal": "400", "--ha-font-weight-medium": "600", "--ha-font-weight-bold": "700",
  "--paper-font-body1_-_font-family": "var(--font-body)", fontFamily: "var(--font-body)",
};

export function CalendarCardPro(p: CalendarCardProProps) {
  const host = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLElement | null>(null);
  const [failed, setFailed] = useState(false);
  const appearance = useAppearance();
  const dark = resolveTheme(appearance.theme) === "dark";

  const config = useMemo(() => ({
    type: "custom:calendar-card-pro",
    entities: p.entities.map((e) => ({ entity: e.entityId, accent_color: e.color })),
    view: p.view,
    language: "fr",
    first_day_of_week: p.firstDay ?? "monday",
    show_week_numbers: p.weekNumbers ? "iso" : null,
    days_to_show: p.daysToShow ?? (p.view === "list" ? 14 : 7),
    toolbar: p.toolbar === false ? { show: false } : { show: true, add_event: false },
    ...(p.height ? { card_height: p.height } : {}),
  }), [p.entities, p.view, p.firstDay, p.weekNumbers, p.toolbar, p.daysToShow, p.height]);
  const configKey = JSON.stringify(config);

  const shimKey = JSON.stringify([p.entities.map((e) => [e.entityId, e.calendarKey]), dark]);
  const hass = useMemo(() => createHass({ entities: p.entities, fetchAgenda: p.fetchAgenda, dark, prefix: p.prefix } satisfies ShimOptions), [shimKey, p.fetchAgenda, p.prefix]);  

  useEffect(() => {
    let cancelled = false;
    loadCalendarCardPro().then(() => {
      if (cancelled || !host.current) return;
      if (!el.current) { purgeCardCache(); el.current = document.createElement("calendar-card-pro"); host.current.appendChild(el.current); }
      const card = el.current as HTMLElement & { setConfig: (c: unknown) => void; hass: unknown };
      patchShadow(card);
      card.setConfig(JSON.parse(configKey));
      card.hass = hass;
    }).catch(() => { if (!cancelled) { setFailed(true); p.onFailure?.(); } });
    return () => { cancelled = true; };
  }, [configKey, hass]);  

  useEffect(() => {
    purgeCardCache();
    window.addEventListener("pagehide", purgeCardCache);
    return () => { window.removeEventListener("pagehide", purgeCardCache); el.current?.remove(); el.current = null; purgeCardCache(); };
  }, []);

  if (failed) return <div role="alert" className="card" style={{ fontSize: 13 }}>Le composant calendrier n’a pas pu être chargé. Utilisez la vue classique.</div>;
  return <div ref={host} className="ccp-host" style={{ ...(THEME_VARS as React.CSSProperties), ...(p.height === "100%" ? { height: "100%" } : {}) }} data-testid="calendar-card-pro" />;
}
