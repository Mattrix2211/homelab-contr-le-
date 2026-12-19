// Docker summary and abnormal-consumption detection (B3-05b). Counts come from the (already permission-filtered) snapshot; thresholds are
// explicit, returned with the answer, and only applied where the engine REALLY reported both sides (usage and limit). Nothing is estimated.
import type { ContainerInfo } from "../types.js";

export const THRESHOLDS = { ramOfLimitPercent: 90, cpuPercent: 90, cpuMeaning: "part d’un cœur (100 % = un cœur complet)" } as const;

export interface DockerSummary { total: number; running: number; stopped: number; degraded: number; restarting: number; paused: number; unhealthy: number }
export function dockerSummary(cs: ContainerInfo[]): DockerSummary {
  const s: DockerSummary = { total: cs.length, running: 0, stopped: 0, degraded: 0, restarting: 0, paused: 0, unhealthy: 0 };
  for (const c of cs) {
    if (c.state === "restarting") s.restarting++;
    else if (c.state === "paused") s.paused++;
    else if (c.state === "running") s.running++;
    else s.stopped++;
    if (c.health === "unhealthy") s.unhealthy++;
    if (c.status === "degraded") s.degraded++;
  }
  return s;
}
export interface Abnormal { id: string; name: string; reason: "ram_near_limit" | "cpu_high" | "restarting" | "unhealthy" | "stopped_unexpectedly"; detail: string }
export function abnormalContainers(cs: ContainerInfo[]): Abnormal[] {
  const out: Abnormal[] = [];
  for (const c of cs) {
    const base = { id: c.id, name: c.name };
    if (c.state === "restarting") out.push({ ...base, reason: "restarting", detail: "Redémarre en boucle" });
    if (c.health === "unhealthy") out.push({ ...base, reason: "unhealthy", detail: "Sonde de santé en échec" });
    if (c.state === "running" && c.ramMb !== undefined && c.ramLimitMb && c.ramLimitMb > 0 && c.ramLimitMb < 1024 * 1024) {   // a limit equal to the host's RAM is "no limit"
      const pct = (c.ramMb / c.ramLimitMb) * 100;
      if (pct >= THRESHOLDS.ramOfLimitPercent) out.push({ ...base, reason: "ram_near_limit", detail: `${Math.round(pct)} % de sa limite mémoire (${Math.round(c.ramMb)} / ${Math.round(c.ramLimitMb)} Mo)` });
    }
    if (c.state === "running" && c.cpuPercent !== undefined && c.cpuPercent >= THRESHOLDS.cpuPercent) out.push({ ...base, reason: "cpu_high", detail: `${Math.round(c.cpuPercent)} % d’un cœur` });
  }
  return out;
}
