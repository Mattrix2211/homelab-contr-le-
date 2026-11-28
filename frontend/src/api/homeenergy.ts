// Hooks of the "Maison & énergie" module (/api/home/:householdId/...). Kept out of hooks.ts on purpose.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";
import { useHouseholds } from "./hooks";

export type HomeKind = "temperature" | "humidity" | "power" | "energy" | "sensor" | "climate" | "light" | "switch" | "cover" | "scene";
export interface HomeEntityConfig { entityId: string; label: string; room: string; kind: HomeKind; commandable: boolean }
export interface HomeDiscovered { entityId: string; name: string; domain: string; kind: HomeKind; room: string; state: string; unit: string; commandable: boolean; selected: boolean }
export type HomeStatus = "ok" | "unavailable" | "stale" | "missing";
export interface HomeDashEntity extends HomeEntityConfig {
  status: HomeStatus; state: string | null; value: number | null; unit: string; lastUpdated: string | null;
  target: number | null; current: number | null; hvacMode: string | null; position: number | null; minTemp: number; maxTemp: number;
}
export interface HomeBreach { ruleId: string; entityId: string; label: string; op: "lt" | "gt"; threshold: number; value: number; unit: string }
export interface HomeDashboard { fetchedAt: string; rooms: { room: string; entities: HomeDashEntity[] }[]; alerts: HomeBreach[] }
export interface HomeTariff { priceKwh: number | null; offpeak: { priceKwh: number; start: string; end: string } | null }
export interface HomeEnergySettings { powerEntity: string | null; energyEntity: string | null; tariff: HomeTariff }
export interface HomeAmount { kwh: number; cost: number | null }
export interface HomeEnergy {
  configured: boolean; settings?: HomeEnergySettings; source?: "energy" | "power"; entityId?: string; unit?: string; error?: string;
  today?: HomeAmount; month?: HomeAmount; last30?: HomeAmount; daily?: { date: string; kwh: number | null; cost: number | null }[];
  dataSince?: string | null; currentPowerW?: number | null;
}
export interface HomeRule { id: string; entityId: string; op: "lt" | "gt"; threshold: number; enabled: boolean }
export type HomeCommand = "turn_on" | "turn_off" | "toggle" | "open" | "close" | "activate" | "set_temperature";

export function useHomeHousehold() {
  const { data, isLoading } = useHouseholds();
  const hh = (data?.households ?? []).find((h) => (h.modules ?? []).some((m) => m.id === "home" && m.enabled && m.level !== "none"));
  const level = hh?.modules.find((m) => m.id === "home")?.level;
  return { householdId: hh?.id, canWrite: level === "write", isLoading };
}

const P = (h: string, p: string) => `/home/${h}${p}`;
const useQ = <T>(key: unknown[], h: string | undefined, path: string, enabled = true, refetchInterval?: number) =>
  useQuery({ queryKey: ["home", h, ...key], enabled: !!h && enabled, queryFn: () => api.get<T>(P(h!, path)), refetchInterval, retry: false });

export const useHomeStatus = (h: string | undefined) => useQ<{ homeAssistant: boolean }>(["status"], h, "/status");
export const useHomeEntities = (h: string | undefined) => useQ<{ entities: HomeEntityConfig[] }>(["entities"], h, "/entities");
export const useHomeDiscover = (h: string | undefined, enabled: boolean) => useQ<{ entities: HomeDiscovered[] }>(["discover"], h, "/discover", enabled);
export const useHomeDashboard = (h: string | undefined, enabled = true) => useQ<HomeDashboard>(["dashboard"], h, "/dashboard", enabled, 10_000);
export const useHomeEnergy = (h: string | undefined, enabled = true) => useQ<HomeEnergy>(["energy"], h, "/energy", enabled, 60_000);
export const useHomeEnergySettings = (h: string | undefined) => useQ<HomeEnergySettings>(["energy-settings"], h, "/energy/settings");
export const useHomeRules = (h: string | undefined) => useQ<{ rules: HomeRule[] }>(["rules"], h, "/alerts/rules");
export const useHomeBreaches = (h: string | undefined, enabled = true) => useQ<{ breaches: HomeBreach[] }>(["breaches"], h, "/alerts", enabled, 30_000);

export function useHomeMutations(h: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["home", h] });
  return {
    saveEntities: useMutation({ mutationFn: (entities: HomeEntityConfig[]) => api.put(P(h, "/entities"), { entities }), onSuccess: refresh }),
    command: useMutation({ mutationFn: (v: { entityId: string; command: HomeCommand; temperature?: number }) => api.post(P(h, "/command"), v), onSuccess: refresh }),
    saveEnergy: useMutation({ mutationFn: (v: HomeEnergySettings) => api.put(P(h, "/energy/settings"), v), onSuccess: refresh }),
    addRule: useMutation({ mutationFn: (v: { entityId: string; op: "lt" | "gt"; threshold: number }) => api.post(P(h, "/alerts/rules"), v), onSuccess: refresh }),
    setRule: useMutation({ mutationFn: (v: { id: string; enabled: boolean }) => api.put(P(h, `/alerts/rules/${v.id}`), { enabled: v.enabled }), onSuccess: refresh }),
    deleteRule: useMutation({ mutationFn: (id: string) => api.delete(P(h, `/alerts/rules/${id}`)), onSuccess: refresh }),
  };
}
