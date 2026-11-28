import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";
import { idemKey } from "./hooks";

export interface Batch { id: string; recipeSlug: string | null; name: string; location: "fridge" | "freezer"; count: number; preparedOn: string; expiresOn: string; status: "expired" | "soon" | "ok" }
export function useBatches(h: string | undefined) {
  return useQuery({ queryKey: ["food", h, "batch"], enabled: !!h, queryFn: () => api.get<{ batches: Batch[] }>(`/food/${h}/batch`) });
}
export function useBatchMutations(h: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["food", h] });
  const k = () => ({ "Idempotency-Key": idemKey() });
  return {
    add: useMutation({ mutationFn: (v: { name: string; recipeSlug?: string | null; location: string; count: number; preparedOn: string; fridgeDays?: number; freezerDays?: number }) => api.post(`/food/${h}/batch`, v, k()), onSuccess: refresh }),
    take: useMutation({ mutationFn: (v: { batchId: string; count?: number }) => api.post(`/food/${h}/batch/take`, { batchId: v.batchId, count: v.count ?? 1 }, k()), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: string) => api.delete(`/food/${h}/batch/${id}`), onSuccess: refresh }),
  };
}
