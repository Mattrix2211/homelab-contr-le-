import { useMemo, useState } from "react";
import { useInfra, useProxmoxGuests } from "../api/hooks";
import { StateBadge } from "../components/StatusBadge";
import { ResourceDrawer, DrawerMetricRow } from "../components/ResourceDrawer";
import { GuestRow } from "../components/GuestRow";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { SkeletonGrid } from "../components/Skeleton";
import { formatPercent, formatUptime } from "../lib/format";
import type { InfraEdge, InfraNode } from "../api/types";

const RELATION_LABEL: Record<InfraEdge["kind"], string> = { hosted_on: "hébergé sur", depends_on: "dépend de", connected_to: "relié à" };

// Everything shown here (names, addresses, relations, states) comes from /api/infra, already filtered server-side for the signed-in user.
// Nothing about the home lab is written in the frontend: a restricted account only ever receives what it is granted.
function NodeCard({ node, children, onOpen }: { node: InfraNode; children?: InfraNode[]; onOpen: () => void }) {
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      <button className="btn btn--ghost" onClick={onOpen} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, textAlign: "left", padding: 0 }}>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: "block", fontFamily: "var(--font-display)", fontWeight: 600, fontSize: 14, overflowWrap: "anywhere" }}>{node.name}</span>
          {(node.role || node.address) && (
            <span className="text-tertiary mono" style={{ fontSize: 11, overflowWrap: "anywhere" }}>{[node.role, node.address].filter(Boolean).join(" · ")}</span>
          )}
        </span>
        <StateBadge state={node.live.state} status={node.live.status} />
      </button>
      {!!children?.length && (
        <div className="row-list">
          {children.map((c) => (
            <div className="row" key={c.id}>
              <span className="row__primary">{c.name}</span>
              <StateBadge state={c.live.state} status={c.live.status} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Infrastructure() {
  const { data, isLoading, error } = useInfra();
  const [openId, setOpenId] = useState<string | null>(null);
  const [view, setView] = useState<"topology" | "relations">("topology");

  const nodes = data?.nodes ?? [];
  const edges = data?.edges ?? [];
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const hosts = nodes.filter((n) => n.type === "host");
  const others = nodes.filter((n) => n.type !== "host");
  const childrenOf = (id: string) => nodes.filter((n) => n.type !== "host" && n.parentId === id);
  // Resources whose parent host is not visible to this user (or absent) are listed on their own, never hidden.
  const orphans = others.filter((n) => !n.parentId || !byId.has(n.parentId));
  const open = openId ? byId.get(openId) : undefined;
  const canGuests = !!data?.canManage && open?.kind === "proxmox";
  const { data: guestsData } = useProxmoxGuests(canGuests);
  const openRelations = open ? edges.filter((e) => e.from === open.id || e.to === open.id) : [];

  return (
    <div className="page">
      <div className="page__header">
        <div className="page__title">Infrastructure</div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className={`btn btn--sm ${view === "topology" ? "btn--primary" : "btn--ghost"}`} onClick={() => setView("topology")}>Ressources</button>
          <button className={`btn btn--sm ${view === "relations" ? "btn--primary" : "btn--ghost"}`} onClick={() => setView("relations")}>Relations</button>
        </div>
      </div>

      {isLoading ? (
        <SkeletonGrid />
      ) : error ? (
        <ErrorState title="Topologie indisponible" description="Impossible de charger la topologie. Réessayez dans un instant." />
      ) : nodes.length === 0 ? (
        <EmptyState
          title={data?.canManage ? "Aucune ressource dans la topologie" : "Aucune ressource accordée à votre profil"}
          description={data?.canManage ? "La découverte proposera les ressources détectées ; vous pourrez aussi en ajouter à la main." : "Demandez à un administrateur de vous accorder l’accès aux ressources utiles."}
        />
      ) : view === "topology" ? (
        <div className="grid grid--hosts">
          {hosts.map((h) => (
            <NodeCard key={h.id} node={h} children={childrenOf(h.id)} onOpen={() => setOpenId(h.id)} />
          ))}
          {orphans.map((n) => (
            <NodeCard key={n.id} node={n} onOpen={() => setOpenId(n.id)} />
          ))}
        </div>
      ) : edges.length === 0 ? (
        <EmptyState title="Aucune relation" description="Aucune relation n’est visible avec vos accès." />
      ) : (
        <div className="card">
          <div className="row-list">
            {edges.map((e) => (
              <div className="row" key={e.id}>
                <span className="row__primary" style={{ overflowWrap: "anywhere" }}>
                  {byId.get(e.from)?.name} <span className="text-tertiary">{RELATION_LABEL[e.kind]}</span> {byId.get(e.to)?.name}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {open && (
        <ResourceDrawer
          title={open.name}
          subtitle={[open.role, open.address].filter(Boolean).join(" · ")}
          status={open.live.status}
          onClose={() => setOpenId(null)}
        >
          <div className="drawer__section">
            <DrawerMetricRow label="État" value={open.live.stateReason ?? "—"} />
            <DrawerMetricRow label="CPU" value={formatPercent(open.live.cpuPercent)} />
            <DrawerMetricRow label="RAM" value={formatPercent(open.live.ramPercent)} />
            <DrawerMetricRow label="Actif depuis" value={formatUptime(open.live.uptimeSeconds)} />
          </div>
          {openRelations.length > 0 && (
            <div className="drawer__section">
              <div className="section-title" style={{ marginBottom: 8 }}>Relations</div>
              <div className="row-list">
                {openRelations.map((e) => (
                  <div className="row" key={e.id}>
                    <span className="row__primary" style={{ overflowWrap: "anywhere" }}>
                      {byId.get(e.from)?.name} <span className="text-tertiary">{RELATION_LABEL[e.kind]}</span> {byId.get(e.to)?.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {canGuests && (
            <div className="drawer__section">
              <div className="section-title" style={{ marginBottom: 8 }}>Machines virtuelles et LXC</div>
              {(guestsData?.guests ?? []).length === 0 ? (
                <EmptyState title="Aucune donnée VM/LXC" description="Aucun invité remonté par l’hyperviseur." />
              ) : (
                <div className="row-list">
                  {guestsData!.guests.map((g) => <GuestRow key={`${g.type}:${g.vmid}`} guest={g} />)}
                </div>
              )}
            </div>
          )}
        </ResourceDrawer>
      )}
    </div>
  );
}
