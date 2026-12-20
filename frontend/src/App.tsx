import { lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./store/auth";
import { AppShell } from "./components/AppShell";
import { Login } from "./pages/Login";
import { Home } from "./pages/Home";

const Cockpit = lazy(() => import("./pages/Cockpit").then((m) => ({ default: m.Cockpit })));
const Finance = lazy(() => import("./pages/Finance").then((m) => ({ default: m.Finance })));
const Food = lazy(() => import("./pages/Food").then((m) => ({ default: m.Food })));
const HomeEnergy = lazy(() => import("./pages/HomeEnergy").then((m) => ({ default: m.HomeEnergy })));
const Organization = lazy(() => import("./pages/Organization").then((m) => ({ default: m.Organization })));
const CalendarPage = lazy(() => import("./pages/Calendar").then((m) => ({ default: m.CalendarPage })));
const Automations = lazy(() => import("./pages/Automations").then((m) => ({ default: m.Automations })));
const Vehicles = lazy(() => import("./pages/Vehicles").then((m) => ({ default: m.Vehicles })));
const Pets = lazy(() => import("./pages/Pets").then((m) => ({ default: m.Pets })));
const Property = lazy(() => import("./pages/Property").then((m) => ({ default: m.Property })));
const Household = lazy(() => import("./pages/Household").then((m) => ({ default: m.Household })));
const Infrastructure = lazy(() => import("./pages/Infrastructure").then((m) => ({ default: m.Infrastructure })));
const Incidents = lazy(() => import("./pages/Incidents").then((m) => ({ default: m.Incidents })));
const ResourceSheet = lazy(() => import("./pages/ResourceSheet").then((m) => ({ default: m.ResourceSheet })));
const Services = lazy(() => import("./pages/Services").then((m) => ({ default: m.Services })));
const Storage = lazy(() => import("./pages/Storage").then((m) => ({ default: m.Storage })));
const Network = lazy(() => import("./pages/Network").then((m) => ({ default: m.Network })));
const HomeAssistant = lazy(() => import("./pages/HomeAssistant").then((m) => ({ default: m.HomeAssistant })));
const Monitoring = lazy(() => import("./pages/Monitoring").then((m) => ({ default: m.Monitoring })));
const Events = lazy(() => import("./pages/Events").then((m) => ({ default: m.Events })));
const AdminCenter = lazy(() => import("./pages/AdminCenter").then((m) => ({ default: m.AdminCenter })));
const Administration = lazy(() => import("./pages/Administration").then((m) => ({ default: m.Administration })));
const Settings = lazy(() => import("./pages/Settings").then((m) => ({ default: m.Settings })));

function RequireAuth({ children }: { children: React.ReactElement }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

import { TechGuard } from "./components/TechGuard";
export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="/" element={<Home />} />
        <Route path="/homelab" element={<TechGuard><Cockpit /></TechGuard>} />
        <Route path="/finances" element={<Finance />} />
        <Route path="/alimentation" element={<Food />} />
        <Route path="/maison" element={<HomeEnergy />} />
        <Route path="/organisation" element={<Organization />} />
        <Route path="/calendrier" element={<CalendarPage />} />
        <Route path="/automatisations" element={<Automations />} />
        <Route path="/vehicules" element={<Vehicles />} />
        <Route path="/animaux" element={<Pets />} />
        <Route path="/immobilier" element={<Property />} />
        <Route path="/foyer" element={<Household />} />
        <Route path="/infrastructure" element={<TechGuard><Infrastructure /></TechGuard>} />
        <Route path="/incidents" element={<TechGuard><Incidents /></TechGuard>} />
        <Route path="/infrastructure/:id" element={<TechGuard><ResourceSheet /></TechGuard>} />
        <Route path="/services" element={<TechGuard><Services /></TechGuard>} />
        <Route path="/storage" element={<TechGuard><Storage /></TechGuard>} />
        <Route path="/network" element={<TechGuard><Network /></TechGuard>} />
        <Route path="/home-assistant" element={<TechGuard><HomeAssistant /></TechGuard>} />
        <Route path="/monitoring" element={<TechGuard><Monitoring /></TechGuard>} />
        <Route path="/events" element={<TechGuard><Events /></TechGuard>} />
        <Route path="/administration" element={<Administration />} />
        <Route path="/administration/centre" element={<AdminCenter />} />
        <Route path="/parametres" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
