// Minimal stand-ins for the three Home Assistant elements Calendar Card Pro draws with (outside its editor):
// <ha-card>, <ha-icon> and <ha-ripple>. Registered once; styled by Master Design System tokens through CSS variables.
import {
  mdiAlertCircleOutline, mdiArrowLeft, mdiCalendar, mdiCircle, mdiClock, mdiClockOutline, mdiInformationOutline, mdiLock, mdiMapMarkerOutline,
  mdiMicrosoftTeams, mdiViewDashboardOutline, mdiWeatherCloudy, mdiWeatherCloudyAlert, mdiWeatherFog, mdiWeatherHail, mdiWeatherLightning,
  mdiWeatherLightningRainy, mdiWeatherNight, mdiWeatherNightPartlyCloudy, mdiWeatherPartlyCloudy, mdiWeatherPouring, mdiWeatherRainy,
  mdiWeatherSnowy, mdiWeatherSnowyRainy, mdiWeatherSunny, mdiWeatherWindy, mdiWeatherWindyVariant,
} from "@mdi/js";

const ICONS: Record<string, string> = {
  "mdi:alert-circle-outline": mdiAlertCircleOutline, "mdi:arrow-left": mdiArrowLeft, "mdi:calendar": mdiCalendar, "mdi:circle": mdiCircle,
  "mdi:clock": mdiClock, "mdi:clock-outline": mdiClockOutline, "mdi:information-outline": mdiInformationOutline, "mdi:lock": mdiLock,
  "mdi:map-marker-outline": mdiMapMarkerOutline, "mdi:microsoft-teams": mdiMicrosoftTeams, "mdi:view-dashboard-outline": mdiViewDashboardOutline,
  "mdi:weather-cloudy": mdiWeatherCloudy, "mdi:weather-cloudy-alert": mdiWeatherCloudyAlert, "mdi:weather-fog": mdiWeatherFog, "mdi:weather-hail": mdiWeatherHail,
  "mdi:weather-lightning": mdiWeatherLightning, "mdi:weather-lightning-rainy": mdiWeatherLightningRainy, "mdi:weather-night": mdiWeatherNight,
  "mdi:weather-night-partly-cloudy": mdiWeatherNightPartlyCloudy, "mdi:weather-partly-cloudy": mdiWeatherPartlyCloudy, "mdi:weather-pouring": mdiWeatherPouring,
  "mdi:weather-rainy": mdiWeatherRainy, "mdi:weather-snowy": mdiWeatherSnowy, "mdi:weather-snowy-rainy": mdiWeatherSnowyRainy, "mdi:weather-sunny": mdiWeatherSunny,
  "mdi:weather-windy": mdiWeatherWindy, "mdi:weather-windy-variant": mdiWeatherWindyVariant,
};

class HaIcon extends HTMLElement {
  static observedAttributes = ["icon"];
  private _icon = "";
  get icon() { return this._icon; }
  set icon(v: string) { this._icon = v ?? ""; this.draw(); }
  connectedCallback() { if (!this._icon) this._icon = this.getAttribute("icon") ?? ""; this.draw(); }
  attributeChangedCallback(_n: string, _o: string | null, v: string | null) { this._icon = v ?? ""; this.draw(); }
  private draw() {
    const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
    const d = ICONS[this._icon] ?? "";
    root.innerHTML = `<style>:host{display:inline-flex;align-items:center;justify-content:center;width:var(--mdc-icon-size,24px);height:var(--mdc-icon-size,24px);color:inherit;vertical-align:middle}svg{width:100%;height:100%;fill:currentColor}</style><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"></path></svg>`;
  }
}

class HaCard extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>:host{display:block;position:relative;overflow:hidden;box-sizing:border-box;background:var(--ha-card-background,var(--card-background-color,transparent));border-radius:var(--ha-card-border-radius,12px);box-shadow:var(--ha-card-box-shadow,none);border:var(--ha-card-border-width,0) solid var(--ha-card-border-color,transparent);color:var(--primary-text-color)}</style><slot></slot>`;
  }
}

class HaRipple extends HTMLElement {
  constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = `<style>:host{position:absolute;inset:0;pointer-events:none;border-radius:inherit}</style>`; }
}

export function registerHaElements() {
  for (const [name, ctor] of [["ha-icon", HaIcon], ["ha-card", HaCard], ["ha-ripple", HaRipple]] as const) {
    if (!customElements.get(name)) customElements.define(name, ctor);
  }
}
