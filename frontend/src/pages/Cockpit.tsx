import { DashboardPage } from "../dashboard/DashboardPage";

/** Homelab cockpit = the user's "homelab" dashboards on the common widget engine (B3-03d). */
export function Cockpit() {
  return <DashboardPage target="homelab" title="Cockpit" />;
}
