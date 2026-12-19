import { Link } from "react-router-dom";
import { useDismissSetup, useSetupChecklist } from "../api/hooks";
import { useAuth } from "../store/auth";
import { ProgressBar } from "../ds";
import { DashboardPage } from "../dashboard/DashboardPage";

function SetupCard() {
  const { data } = useSetupChecklist();
  const dismiss = useDismissSetup();
  if (!data?.items || data.dismissed || data.complete) return null;
  const done = data.items.filter((i) => i.done).length;
  return (
    <section className="ds-card setup-card" aria-label="Premiers pas">
      <div className="widget__head">
        <div className="section-title">Premiers pas · {done}/{data.items.length}</div>
        <button className="btn btn--sm btn--ghost" onClick={() => dismiss.mutate()}>Masquer</button>
      </div>
      <ProgressBar value={done} max={data.items.length} label="Avancement des premiers pas" />
      <ul className="setup-list setup-list--cols">
        {data.items.map((i) => (
          <li key={i.id} className={i.done ? "is-done" : ""}>
            <span aria-hidden className="setup-check">{i.done ? "✓" : ""}</span>
            {i.done ? <span>{i.label}<span className="sr-only"> (fait)</span></span> : <Link to={i.path}>{i.label}</Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}


/** Home = the user's dashboards (B3-03). The "Premiers pas" card sits above them and disappears once done or dismissed. */
export function Home() {
  const { user } = useAuth();
  return <DashboardPage target="home" title={`Bonjour ${user?.displayName ?? ""}`.trim()} above={<SetupCard />} />;
}
