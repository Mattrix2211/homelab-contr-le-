import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./store/auth";
import { AppShell } from "./components/AppShell";
import { Login } from "./pages/Login";
import { Cockpit } from "./pages/Cockpit";
import { Home } from "./pages/Home";
import { Finance } from "./pages/Finance";
import { Food } from "./pages/Food";
import { HomeEnergy } from "./pages/HomeEnergy";
import { Organization } from "./pages/Organization";
import { CalendarPage } from "./pages/Calendar";
import { Automations } from "./pages/Automations";
import { Vehicles } from "./pages/Vehicles";
import { Pets } from "./pages/Pets";
import { Property } from "./pages/Property";
import { Household } from "./pages/Household";
import { Infrastructure } from "./pages/Infrastructure";
import { Services } from "./pages/Services";
import { Storage } from "./pages/Storage";
import { Network } from "./pages/Network";
import { HomeAssistant } from "./pages/HomeAssistant";
import { Monitoring } from "./pages/Monitoring";
import { Events } from "./pages/Events";
import { Administration } from "./pages/Administration";
import { Settings } from "./pages/Settings";

function RequireAuth({ children }: { children: React.ReactElement }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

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
        <Route path="/homelab" element={<Cockpit />} />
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
        <Route path="/infrastructure" element={<Infrastructure />} />
        <Route path="/services" element={<Services />} />
        <Route path="/storage" element={<Storage />} />
        <Route path="/network" element={<Network />} />
        <Route path="/home-assistant" element={<HomeAssistant />} />
        <Route path="/monitoring" element={<Monitoring />} />
        <Route path="/events" element={<Events />} />
        <Route path="/administration" element={<Administration />} />
        <Route path="/parametres" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
