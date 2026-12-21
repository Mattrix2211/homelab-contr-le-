import { PageHeader } from "../ds";
import { useServices, useHomeAssistantRestart } from "../api/hooks";
import { ServiceCard } from "../components/ServiceCard";
import { OpenLinkButton } from "../components/OpenLinkButton";
import { ActionButton } from "../components/ActionButton";
import { HaEntityHealth } from "../components/HaEntityHealth";
import { HaDiagnostic } from "../components/HaDiagnostic";

const DOMOTIQUE_IDS = ["home-assistant", "mosquitto", "zigbee2mqtt", "matterbridge"];

export function HomeAssistant() {
  const { data } = useServices();
  const restart = useHomeAssistantRestart();
  const services = (data?.services ?? []).filter((s) => DOMOTIQUE_IDS.includes(s.id));

  return (
    <div className="page">
      <PageHeader title="Home Assistant" actions={<OpenLinkButton linkKey="homeassistant" label="Ouvrir Home Assistant" />} />

      <HaDiagnostic />

      {services.length > 0 && (
        <div className="grid grid--services">
          {services.map((s) => (
            <ServiceCard key={s.id} service={s} />
          ))}
        </div>
      )}

      <HaEntityHealth />

      <details className="card" data-testid="ha-advanced">
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>Actions avancées</summary>
        <div style={{ marginTop: 12 }}>
          <ActionButton
            label="Redémarrer Home Assistant"
            level={2}
            confirmBody="Toutes les automatisations et le tableau de bord seront brièvement indisponibles. À ne faire qu’après les vérifications ci-dessus."
            onRun={() => restart.mutateAsync()}
          />
        </div>
      </details>
    </div>
  );
}
