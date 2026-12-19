import { useAuth } from "../store/auth";
import { DashboardPage } from "../dashboard/DashboardPage";
import { SetupCardFallback } from "../dashboard/widgets/setup";

/**
 * Home = the user's dashboards (B3-03). "Premiers pas" is a widget of the default dashboard; a dashboard saved before the widget existed
 * (default one only) gets the same compact card above it until the widget is added from the catalogue.
 */
export function Home() {
  const { user } = useAuth();
  return <DashboardPage target="home" title={`Bonjour ${user?.displayName ?? ""}`.trim()}
    above={({ isDefault, config }) => (isDefault && config && !config.items.some((i) => i.type === "setup-checklist") ? <SetupCardFallback /> : null)} />;
}
