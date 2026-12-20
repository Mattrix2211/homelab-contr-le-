import { mdiHomeOutline, mdiWalletOutline, mdiFoodApple, mdiHomeLightningBoltOutline, mdiCheckboxMarkedCircleOutline, mdiCalendarMonthOutline, mdiCarOutline, mdiPawOutline, mdiDomain, mdiViewDashboardOutline, mdiServerNetwork, mdiDocker, mdiHarddisk, mdiLan, mdiHomeAutomation, mdiChartLine, mdiBellOutline, mdiAccountGroupOutline, mdiRobotOutline, mdiShieldAccountOutline, mdiCogOutline, mdiDotsHorizontal, mdiAlertDecagramOutline } from "@mdi/js";

export const NAV_ICONS: Record<string, string> = {
  home: mdiHomeOutline, finance: mdiWalletOutline, food: mdiFoodApple, "home-energy": mdiHomeLightningBoltOutline,
  organization: mdiCheckboxMarkedCircleOutline, calendar: mdiCalendarMonthOutline, vehicles: mdiCarOutline, pets: mdiPawOutline, property: mdiDomain,
  homelab: mdiViewDashboardOutline, infrastructure: mdiServerNetwork, services: mdiDocker, storage: mdiHarddisk, network: mdiLan,
  "home-assistant": mdiHomeAutomation, monitoring: mdiChartLine, events: mdiBellOutline, incidents: mdiAlertDecagramOutline, household: mdiAccountGroupOutline,
  automations: mdiRobotOutline, administration: mdiShieldAccountOutline, settings: mdiCogOutline,
};
export const MORE_ICON = mdiDotsHorizontal;

export function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="currentColor" style={{ flexShrink: 0 }}><path d={d} /></svg>;
}
