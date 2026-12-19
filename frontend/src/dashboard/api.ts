import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import type { CatalogWidget, DashboardConfig, DashboardDetail, DashboardSummary, Target, TemplateSummary } from "./types";

const key = {
  list: (t: Target) => ["dashboards", t] as const,
  one: (id: string) => ["dashboards", "one", id] as const,
  catalog: (t: Target) => ["dashboards", "catalog", t] as const,
};

export function useDashboards(target: Target) {
  return useQuery({ queryKey: key.list(target), queryFn: () => api.get<{ dashboards: DashboardSummary[]; limits: { dashboards: number } }>(`/dashboards?target=${target}`) });
}
export function useDashboard(id: string | undefined) {
  return useQuery({ queryKey: key.one(id ?? ""), enabled: !!id, queryFn: () => api.get<DashboardDetail>(`/dashboards/${id}`) });
}
export function useCatalog(target: Target, enabled = true) {
  return useQuery({ queryKey: key.catalog(target), enabled, queryFn: () => api.get<{ widgets: CatalogWidget[] }>(`/dashboards/catalog?target=${target}`) });
}

export function useTemplates(target: Target, enabled = true) {
  return useQuery({ queryKey: ["dashboards", "templates", target], enabled, queryFn: () => api.get<{ templates: TemplateSummary[] }>(`/dashboards/templates?target=${target}`) });
}

/** Save with the version the editor started from; a 409 means another device saved first (never overwritten silently). */
export function useSaveDashboard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: { id: string; version: number; config?: DashboardConfig; name?: string }) => api.put<DashboardDetail>(`/dashboards/${p.id}`, { version: p.version, config: p.config, name: p.name }),
    onSuccess: (d) => { qc.setQueryData(key.one(d.dashboard.id), d); qc.invalidateQueries({ queryKey: ["dashboards", d.dashboard.target] }); },
  });
}
const invalidateAll = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ["dashboards"] });
export function useCreateDashboard() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (p: { target: Target; name: string; copyFrom?: string; template?: string }) => api.post<DashboardDetail>("/dashboards", p), onSuccess: () => invalidateAll(qc) });
}
export function useDuplicateDashboard() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => api.post<DashboardDetail>(`/dashboards/${id}/duplicate`), onSuccess: () => invalidateAll(qc) });
}
export function useSetDefaultDashboard() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => api.put(`/dashboards/${id}/default`), onSuccess: () => invalidateAll(qc) });
}
export function useDeleteDashboard() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => api.delete(`/dashboards/${id}`), onSuccess: () => invalidateAll(qc) });
}
export function useReorderDashboards() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (p: { target: Target; ids: string[] }) => api.put("/dashboards/order", p), onSuccess: () => invalidateAll(qc) });
}
