import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";

export interface ParamDef { key: string; label: string; kind: "number" | "text" | "select"; default?: string | number; min?: number; max?: number; options?: { value: string; label: string }[] }
export interface TriggerDef { id: string; label: string; description: string; module: string; params: ParamDef[]; produces: "product" | "generic" }
export interface ActionDef { id: string; label: string; description: string; module: string; needs?: "product"; params: ParamDef[] }
export interface Flow {
  id: string; householdId: string; spaceId: string; spaceKind: "common" | "private"; name: string; enabled: boolean;
  trigger: { kind: string; params: Record<string, string | number> }; action: { kind: string; params: Record<string, string | number> };
  cooldownHours: number; lastRunAt: string | null; lastStatus: string | null; mine: boolean; editable: boolean;
  recent: { status: string; message: string; at: string }[];
}
export function useFlowCatalog() {
  return useQuery({ queryKey: ["flows", "catalog"], queryFn: () => api.get<{ triggers: TriggerDef[]; actions: ActionDef[] }>("/flows/catalog") });
}
export function useFlows() {
  return useQuery({ queryKey: ["flows"], queryFn: () => api.get<{ flows: Flow[] }>("/flows") });
}
export function useFlowMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["flows"] });
  return {
    create: useMutation({ mutationFn: (v: { spaceId: string; name: string; trigger: { kind: string; params: Record<string, string | number> }; action: { kind: string; params: Record<string, string | number> }; cooldownHours: number }) => api.post("/flows", v), onSuccess: refresh }),
    toggle: useMutation({ mutationFn: (v: { id: string; enabled: boolean }) => api.put(`/flows/${v.id}/enabled`, { enabled: v.enabled }), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: string) => api.delete(`/flows/${id}`), onSuccess: refresh }),
    simulate: useMutation({ mutationFn: (id: string) => api.post<{ occurrences: number; wouldRun: number; sample: string[] }>(`/flows/${id}/simulate`) }),
    run: useMutation({ mutationFn: (id: string) => api.post<{ ran: number; skipped: number; error?: string }>(`/flows/${id}/run`), onSettled: refresh }),
  };
}
