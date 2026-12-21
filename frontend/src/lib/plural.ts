/** French agreement: 0 and 1 are singular. `plural("alerte critique", 2)` -> "alertes critiques" is NOT guessed: pass both forms. */
export const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
/** "+ 3 autres" / "+ 1 autre" */
export const moreText = (n: number) => `+ ${n} ${n > 1 ? "autres" : "autre"}`;

/** Shared French agreement for COUNTERS ("1 ressource", "5 ressources", "1 absente temporairement", "3 obsolètes"): never "(s)". */
export const nombreFr = (n: number, one: string, many?: string) => `${n} ${n > 1 ? (many ?? `${one}s`) : one}`;
export type FrNoun = { one: string; many: string };
/** life-cycle states of a resource, feminine singular / plural (the nouns they qualify are "ressource(s)") */
export const LIFECYCLE_FR: Record<string, FrNoun> = {
  discovered: { one: "découverte", many: "découvertes" }, proposed: { one: "proposée", many: "proposées" }, confirmed: { one: "confirmée", many: "confirmées" }, active: { one: "active", many: "actives" },
  voluntary_stop: { one: "en arrêt volontaire", many: "en arrêt volontaire" }, temporarily_absent: { one: "absente temporairement", many: "absentes temporairement" }, obsolete: { one: "obsolète", many: "obsolètes" }, archived: { one: "archivée", many: "archivées" },
};
export const lifecycleCount = (state: string, n: number) => { const f = LIFECYCLE_FR[state]; return f ? `${n} ${n > 1 ? f.many : f.one}` : `${n} ${state.replace(/_/g, " ")}`; };
/** technical kinds shown to the user in French; the raw identifier stays available in the detail views */
export const KIND_FR: Record<string, string> = {
  vm: "Machine virtuelle", lxc: "Conteneur LXC", container: "Conteneur Docker", stack: "Pile Compose", "docker-host": "Hôte Docker", proxmox: "Hyperviseur Proxmox", truenas: "NAS TrueNAS", standalone: "Machine", host: "Hôte",
  service: "Service", device: "Équipement", router: "Routeur", switch: "Commutateur", network: "Réseau", storage: "Stockage",
};
export const kindFr = (kind: string) => KIND_FR[kind] ?? kind;
