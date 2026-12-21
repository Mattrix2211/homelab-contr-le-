// B3-05d / stabilisation: protected resources. A protected container or guest can never be stopped, restarted, paused or shut down through
// Squale (UI, API, automation, quick action: everything goes through runAction, which asks here).
// MANDATORY protections are computed from the live topology and cannot be removed by anyone; administrators may add their own (stored).
//
// Squale's own identity is NOT derived from one signal (see selfIdentity.ts). When it cannot be established with certainty the behaviour is
// CONSERVATIVE: every interrupting action is refused with an explanation (starting something is never blocked). Nothing here depends on a
// container name: "nginx-proxy-manager", "md-beta-backend-1"... are only examples that happen to be matched through labels/identity/topology.
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { SERVICES } from "../config/registry.js";
import { getSnapshot } from "./monitoring.js";
import { listEdges, listNodes } from "./infra.js";
import { dockerAvailable } from "../integrations/docker.js";
import { resolveIdentity, selfSignals, type InvContainer, type SelfIdentity } from "./selfIdentity.js";
import type { ContainerGuard } from "../types.js";

export interface Protection { id: string; kind: "container" | "guest"; ref: string; label: string; reason: string; mandatory: boolean }
/** Actions that interrupt something. Starting is never blocked. */
export const INTERRUPTING = new Set(["container.stop", "container.restart", "container.pause", "guest.shutdown", "guest.reboot"]);

/** an empty container list means the inventory was never collected (startup) or the agent is unreachable: Squale itself is a container, so a healthy inventory is never empty */
export interface Snap { containers: InvContainer[] }
const lc = (s: string) => s.toLowerCase();
const idMatch = (a: string, b: string) => !!a && !!b && (a.startsWith(b) || b.startsWith(a));
const inventoryUsable = (snap: Snap) => snap.containers.length > 0;

export function identityOf(snap: Snap = getSnapshot() as Snap): SelfIdentity { return resolveIdentity(snap.containers, inventoryUsable(snap)); }

const REMEDY = "Indiquez le conteneur de Squale avec SQUALE_SELF_CONTAINER (nom ou identifiant) dans le fichier d’environnement, ou recréez la pile avec le fichier Compose fourni (étiquette com.squale.role).";
/** The conservative refusal that applies to EVERY container when Squale cannot tell which container it is. */
export function blanketReason(id: SelfIdentity): string | null {
  if (id.status === "unknown") return `Squale n’a pas pu déterminer lequel de ces conteneurs le fait fonctionner : par précaution aucun arrêt ni redémarrage n’est proposé. ${REMEDY}`;
  if (id.status === "no_inventory") return "L’inventaire Docker n’est pas encore disponible (démarrage ou agent injoignable) : impossible de vérifier que la cible n’est pas Squale, donc aucun arrêt ni redémarrage pour le moment.";
  return null;
}
/** the Docker integration can be replaced wholesale by a test double: no integration means nothing to verify against */
const dockerOn = () => { try { return !!dockerAvailable(); } catch { return false; } };
const hostGuestRefs = () => (process.env.SQUALE_HOST_GUEST ?? "").split(",").map((s) => s.trim()).filter(Boolean);

// ---- B3-05e: identity of a container by several independent signals, never by its name alone.
/** a recreated container may carry a "<12 hex>_" prefix: the name is compared without it */
export const canonName = (n: string) => lc(n).replace(/^[0-9a-f]{12}_/, "");
/** "ghcr.io/org/app:1.2" -> "org/app"; "jc21/app@sha256:…" -> "jc21/app"; a bare digest identifies nothing */
export const imageRepo = (img = ""): string => { const i = lc(img); if (!i || i.startsWith("sha256:")) return ""; return i.replace(/@.*$/, "").replace(/:[^/:]*$/, "").replace(/^[^/]*[.:][^/]*\//, ""); };
export interface Signature { names: string[]; services: string[]; images: string[] }
export const signatureOf = (meta: any): Signature => ({ names: (meta?.containerNames ?? []) as string[], services: meta?.composeService ? [String(meta.composeService)] : [], images: meta?.image ? [String(meta.image)] : [] });
/** any ONE signal is enough: protecting too much is safe, protecting too little is not (several containers of the same image are all protected) */
export function matchesSignature(c: InvContainer, s: Signature): boolean {
  const n = canonName(c.name);
  if (s.names.some((x) => canonName(x) === n)) return true;
  if (c.composeService && s.services.some((x) => lc(x) === lc(c.composeService!))) return true;
  const r = imageRepo(c.image); return !!r && s.images.some((x) => imageRepo(x) === r);
}

export function mandatoryProtections(snap: Snap = getSnapshot() as Snap): Protection[] {
  const out = new Map<string, Protection>();
  const add = (kind: "container" | "guest", ref: string, label: string, reason: string) => { const k = `${kind}:${lc(ref)}`; if (!out.has(k)) out.set(k, { id: `m:${k}`, kind, ref, label, reason, mandatory: true }); };
  const identity = identityOf(snap);
  const byName = new Map(snap.containers.map((c) => [lc(c.name), c]));
  for (const n of identity.names) {
    const c = byName.get(lc(n));
    const own = c?.self ? "Agent Docker de Squale : l’arrêter couperait la commande des conteneurs" : c?.squaleRole ? "Service de Squale (étiquette com.squale.role)" : c && c.stack && identity.stacks.includes(c.stack) ? "Fait partie de la pile Squale (backend, agent Docker, interface ou proxy d’accès)" : "Squale lui-même : l’arrêter couperait l’outil qui permet de le relancer";
    add("container", n, n, own);
  }
  for (const n of (process.env.SQUALE_PROTECTED_CONTAINERS ?? "").split(",").map((x) => x.trim()).filter(Boolean)) add("container", n, n, "Protégé par SQUALE_PROTECTED_CONTAINERS");
  // B3-05e: a key service (proxy / DNS that give access to Squale, and what they depend on) is recognised by SEVERAL independent signals — see
  // matchesSignature. Only containers that EXIST in the inventory are listed: no phantom alias, and a renamed / recreated container is still found.
  const PROXY = "Proxy inverse nécessaire à l’accès à Squale", DNS = "DNS nécessaire à la résolution des noms";
  const addMatches = (sig: Signature, reason: string) => { for (const c of snap.containers) if (matchesSignature(c, sig)) add("container", c.name, c.name, reason); };
  for (const s of SERVICES) if (s.id === "npm" || s.id === "adguard") addMatches({ names: s.containerNames ?? [], services: [], images: s.imageHints ?? [] }, s.id === "npm" ? PROXY : DNS);
  const nodes = listNodes(); const byId = new Map(nodes.map((n) => [n.id, n]));
  const key = /proxy|npm|caddy|traefik|adguard|dns/i;
  const protectedNodeIds = new Set<string>();
  for (const n of nodes) if (n.type === "service" && n.critical && key.test(n.name)) {
    protectedNodeIds.add(n.id);
    addMatches(signatureOf(n.meta), /dns|adguard/i.test(n.name) ? DNS : "Proxy nécessaire à l’accès à Squale");
  }
  // the machine (LXC / VM) that hosts the Docker engine, hence Squale
  for (const n of nodes) { const vmid = (n.meta as any)?.vmid; if ((n.meta as any)?.dockerHost && vmid) add("guest", `${(n.kind === "vm" ? "qemu" : "lxc")}/${vmid}`, n.name, "Machine qui héberge Docker, donc Squale"); }
  for (const g of hostGuestRefs()) add("guest", g, g, "Machine qui héberge Docker, donc Squale (SQUALE_HOST_GUEST)");
  // indispensable dependencies of what is protected (depends_on edges, one level of chain closure)
  const edges = listEdges().filter((e) => e.kind === "depends_on");
  const queue = [...protectedNodeIds]; const seen = new Set(queue);
  while (queue.length) { const id = queue.shift()!; for (const e of edges) if (e.from === id && !seen.has(e.to)) { seen.add(e.to); queue.push(e.to); const d = byId.get(e.to); if (d) addMatches(signatureOf(d.meta), `Dépendance indispensable de ${byId.get(id)?.name ?? "une ressource protégée"}`); } }
  return [...out.values()];
}
export function customProtections(snap?: Snap): Protection[] {
  const rows = db.prepare("SELECT * FROM protected_resources ORDER BY created_at").all() as any[];
  const out: Protection[] = [];
  for (const r of rows) {
    const base: Protection = { id: r.id, kind: r.kind, ref: r.ref, label: r.ref, reason: r.reason || "Protection ajoutée par un administrateur", mandatory: false };
    out.push(base);
    // B3-05e: the container the administrator protected may have been renamed or recreated: recognise it by the signature taken at the time
    if (r.kind === "container" && r.signature && snap) {
      let sig: Signature | null = null; try { sig = JSON.parse(r.signature) as Signature; } catch { /* unreadable signature: the name still protects */ }
      if (sig) for (const c of snap.containers) if (lc(c.name) !== lc(r.ref) && matchesSignature(c, sig)) out.push({ ...base, ref: c.name, label: c.name, reason: `${base.reason} (reconnu après changement de nom ou recréation)` });
    }
  }
  return out;
}
export function addCustomProtection(kind: "container" | "guest", ref: string, reason: string, by: string, snap: Snap = getSnapshot() as Snap): Protection | "exists" {
  if (db.prepare("SELECT 1 FROM protected_resources WHERE kind = ? AND lower(ref) = lower(?)").get(kind, ref)) return "exists";
  const id = randomUUID();
  const c = kind === "container" ? snap.containers.find((x) => lc(x.name) === lc(ref) || x.id === ref) : undefined;
  const signature = c ? JSON.stringify({ names: [c.name], services: c.composeService ? [c.composeService] : [], images: c.image ? [c.image] : [] } satisfies Signature) : "";
  db.prepare("INSERT INTO protected_resources (id, kind, ref, reason, created_by, signature) VALUES (?, ?, ?, ?, ?, ?)").run(id, kind, ref, reason, by, signature);
  return { id, kind, ref, label: ref, reason: reason || "Protection ajoutée par un administrateur", mandatory: false };
}
export function removeCustomProtection(id: string): boolean { return db.prepare("DELETE FROM protected_resources WHERE id = ?").run(id).changes > 0; }
export const allProtections = (snap?: Snap) => [...mandatoryProtections(snap), ...customProtections(snap ?? (getSnapshot() as Snap))];

/** Resolves what an action targets: an inventory container (matched by name, short id, full id or any id prefix), or "<qemu|lxc>/<vmid>". */
export function normaliseTarget(actionKey: string, target: string, snap: Snap = getSnapshot() as Snap): { kind: "container" | "guest"; ref: string; known: boolean } | null {
  if (actionKey.startsWith("container.")) {
    const t = target.trim();
    const c = snap.containers.find((x) => x.id === t || lc(x.name) === lc(t) || (t.length >= 4 && /^[0-9a-f]+$/i.test(t) && idMatch(x.id, lc(t))));
    return { kind: "container", ref: c?.name ?? target, known: !!c };
  }
  if (actionKey.startsWith("guest.")) return { kind: "guest", ref: target.trim().replace(":", "/").toLowerCase(), known: true };
  return null;
}
const blocked = (reason: string, mandatory = true): Protection => ({ id: "b:conservative", kind: "container", ref: "*", label: "Précaution", reason, mandatory });

export function protectionFor(actionKey: string, target: string, snap: Snap = getSnapshot() as Snap): Protection | null {
  if (!INTERRUPTING.has(actionKey)) return null;
  const t = normaliseTarget(actionKey, target, snap); if (!t) return null;
  if (t.kind === "container") {
    const id = identityOf(snap); const why = blanketReason(id);
    // nothing to verify against when Docker is not even configured (the action then fails by itself)
    if (why && (dockerOn() || id.status === "unknown")) return blocked(why);
    if (!t.known && dockerOn()) return blocked("Cette cible n’existe pas dans l’inventaire Docker actuel (conteneur recréé ou identifiant périmé) : actualisez la liste avant de recommencer.");
  } else if (selfSignals().inContainer && !allProtections(snap).some((p) => p.kind === "guest")) {
    return blocked("Squale ne sait pas quelle machine héberge Docker : par précaution aucun arrêt ni redémarrage de machine n’est possible. Désignez-la dans Infrastructure (hôte Docker) ou avec SQUALE_HOST_GUEST (ex. lxc/100).");
  }
  return allProtections(snap).find((p) => p.kind === t.kind && lc(p.ref) === lc(t.ref)) ?? null;
}

/** What the UI is told for each container: protected (this one), blocked (conservative mode), or nothing. Computed once per snapshot. */
export function containerGuards(snap: Snap): Map<string, ContainerGuard> {
  const out = new Map<string, ContainerGuard>();
  if (!snap.containers.length) return out;
  const id = identityOf(snap); const why = blanketReason(id);
  const prot = allProtections(snap).filter((p) => p.kind === "container");
  for (const c of snap.containers) {
    const p = prot.find((x) => lc(x.ref) === lc(c.name));
    if (p) out.set(c.name, { kind: "protected", reason: p.reason, mandatory: p.mandatory });
    else if (why && dockerOn()) out.set(c.name, { kind: "blocked", reason: why, mandatory: true });
  }
  return out;
}

/** How Squale recognised itself, for administrators (diagnostic: signals only, no secret). */
export function identityView(snap: Snap = getSnapshot() as Snap) {
  const id = identityOf(snap);
  const label: Record<string, string> = {
    identified: "Squale a identifié son propre conteneur",
    stack: "Squale protège sa pile entière (son conteneur exact n’a pas pu être désigné)",
    unknown: "Squale ne sait pas lequel de ces conteneurs il est : arrêts et redémarrages refusés par précaution",
    no_inventory: "Inventaire Docker indisponible : arrêts et redémarrages refusés par précaution",
    not_containerised: "Squale ne tourne pas dans un conteneur : rien à protéger côté Docker",
  };
  return { status: id.status, label: label[id.status], signals: id.signals, protectedNames: id.names, stacks: id.stacks, advice: blanketReason(id) ? REMEDY : null, hostGuestKnown: allProtections(snap).some((p) => p.kind === "guest") };
}
