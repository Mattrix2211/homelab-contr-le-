// Hooks du moteur « actifs » (véhicules, animaux, immobilier). Séparés de hooks.ts pour limiter les conflits de fusion.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";

export type AssetKind = "vehicle" | "pet" | "property";
export interface AssetSpace { spaceId: string; householdId?: string; household: string; kind: "common" | "private"; canWrite: boolean; canPostFinance: boolean }
export interface DueItem { id: string; kind: string; label: string; date: string; overdue: boolean; daysLeft: number }
// Tous les champs sont optionnels : l'interface doit survivre à une réponse vide.
export interface AssetSummary {
  kind?: AssetKind; dues?: DueItem[];
  // véhicule
  currentKm?: number | null; distanceKm?: number; avgConsumptionL100?: number | null; lastConsumptionL100?: number | null;
  consumptionSeries?: { date: string; l100: number; km: number }[]; odometerSeries?: { date: string; km: number }[];
  costPerKmCents?: number | null; runningCostCents?: number; purchaseCents?: number; tcoCents?: number; yearlyCostCents?: number | null;
  costByKind?: Record<string, number>; costByYear?: Record<string, number>; fuelLiters?: number; fuelCents?: number;
  // animal
  ageYears?: number | null; weightSeries?: { date: string; kg: number }[]; latestKg?: number | null; trend?: "up" | "down" | "stable" | null; trendKgPerMonth?: number | null;
  vetCents?: number; foodCents?: number; expenseCents?: number; totalCostCents?: number;
  // bien
  valueCents?: number | null; monthsCovered?: number; rentMonthlyCents?: number; grossYield?: number | null; netMonthlyCents?: number; netYearCents?: number;
  windowNetCents?: number; worksCents?: number; loanMonthlyCents?: number; monthly?: { month: string; rent: number; out: number; net: number }[];
}
export interface Asset { id: string; spaceId: string; kind: AssetKind; name: string; data: Record<string, unknown>; createdAt: string; archivedAt: string | null; summary?: AssetSummary }
export interface AssetRecord {
  id: string; assetId: string; kind: string; date: string; amountCents: number | null; value: number | null; note: string; dueDate: string | null;
  odometerKm: number | null; nextKm: number | null; ref: string | null;
  doneAt?: string | null; renewMonths?: number | null; renewedFrom?: string | null;
}
export interface RecordInput {
  clientId?: string; kind: string; date: string; amountCents?: number | null; value?: number | null; note?: string; dueDate?: string | null;
  odometerKm?: number | null; nextKm?: number | null; renewMonths?: number | null; postToFinance?: { accountId: string; categoryId?: string | null };
}
export interface FinanceOutcome { status: "posted" | "already" | "failed" | "pending" }

export function useAssetSpaces(kind: AssetKind) {
  return useQuery({ queryKey: ["assets", "spaces", kind], queryFn: () => api.get<{ spaces?: AssetSpace[] }>(`/assets/spaces?kind=${kind}`) });
}
export function useAssets(spaceId: string | undefined, kind: AssetKind, archived = false) {
  return useQuery({ queryKey: ["assets", spaceId, "list", kind, archived], enabled: !!spaceId, queryFn: () => api.get<{ assets?: Asset[] }>(`/assets/${spaceId}/assets?kind=${kind}${archived ? "&archived=1" : ""}`) });
}
export function useAssetSummary(spaceId: string | undefined, id: string | undefined) {
  return useQuery({ queryKey: ["assets", spaceId, "asset", id], enabled: !!spaceId && !!id, queryFn: () => api.get<{ asset?: Asset; summary?: AssetSummary }>(`/assets/${spaceId}/assets/${id}/summary`) });
}
export function useAssetRecords(spaceId: string | undefined, id: string | undefined) {
  return useQuery({ queryKey: ["assets", spaceId, "records", id], enabled: !!spaceId && !!id, queryFn: () => api.get<{ records?: AssetRecord[] }>(`/assets/${spaceId}/assets/${id}/records`) });
}
export function useAssetMutations(spaceId: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["assets", spaceId] });
  const base = `/assets/${spaceId}/assets`;
  return {
    create: useMutation({ mutationFn: (v: { kind: AssetKind; name: string; data: Record<string, unknown> }) => api.post<{ id: string }>(base, v), onSuccess: refresh }),
    update: useMutation({ mutationFn: (v: { id: string; patch: { name?: string; data?: Record<string, unknown>; archived?: boolean } }) => api.patch(`${base}/${v.id}`, v.patch), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: string) => api.delete(`${base}/${id}`), onSuccess: refresh }),
    addRecord: useMutation({ mutationFn: (v: { assetId: string; record: RecordInput }) => api.post<{ id: string; duplicate?: boolean; finance?: FinanceOutcome }>(`${base}/${v.assetId}/records`, v.record), onSuccess: refresh }),
    patchRecord: useMutation({ mutationFn: (v: { assetId: string; id: string; patch: Record<string, unknown> }) => api.patch(`${base}/${v.assetId}/records/${v.id}`, v.patch), onSuccess: refresh }),
    completeRecord: useMutation({ mutationFn: (v: { assetId: string; id: string }) => api.post<{ ok: boolean; alreadyDone?: boolean; next: { id: string; dueDate: string } | null }>(`${base}/${v.assetId}/records/${v.id}/complete`, {}), onSuccess: refresh }),
    removeRecord: useMutation({ mutationFn: (v: { assetId: string; id: string }) => api.delete(`${base}/${v.assetId}/records/${v.id}?confirm=1`), onSuccess: refresh }),
    postFinance: useMutation({ mutationFn: (v: { assetId: string; id: string; accountId: string; categoryId?: string | null }) => api.post<{ finance: FinanceOutcome }>(`${base}/${v.assetId}/records/${v.id}/post-finance`, { accountId: v.accountId, categoryId: v.categoryId ?? null }), onSuccess: refresh }),
  };
}
