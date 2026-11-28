import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";

export interface AgendaItem { id: string; source: "task" | "milestone" | "event" | "finance" | "asset" | "meal" | "other"; title: string; start: string; end: string | null; allDay: boolean; color?: string | null; calendar?: string | null; calendarKey?: string | null; location?: string | null; done?: boolean }
export interface CalendarAccount { id: string; name: string; serverUrl: string; username: string; lastSyncAt: string | null; lastError: string | null; calendars: { url: string; name: string; color: string | null; enabled: boolean }[] }
export interface UserNotification { id: string; title: string; body: string; link: string | null; createdAt: string; readAt: string | null }
export interface UserChannel { kind: "discord" | "homeassistant"; enabled: boolean; lastTestAt: string | null; lastTestOk: boolean | null }

export function useAgenda(spaceId: string | undefined, from: string, to: string) {
  return useQuery({ queryKey: ["org", spaceId, "agenda", from, to], enabled: !!spaceId, queryFn: () => api.get<{ items: AgendaItem[]; errors: { source: string; error: string }[] }>(`/org/${spaceId}/agenda?from=${from}&to=${to}`) });
}
export function useCalendarAccounts(spaceId: string | undefined) {
  return useQuery({ queryKey: ["org", spaceId, "cal-accounts"], enabled: !!spaceId, queryFn: () => api.get<{ accounts: CalendarAccount[] }>(`/org/${spaceId}/calendar-accounts`) });
}
export function useCalendarMutations(spaceId: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["org", spaceId] });
  return {
    add: useMutation({ mutationFn: (v: { name: string; serverUrl: string; username: string; password: string }) => api.post<{ id: string; calendars: number }>(`/org/${spaceId}/calendar-accounts`, v), onSuccess: refresh }),
    refreshAccount: useMutation({ mutationFn: (id: string) => api.post(`/org/${spaceId}/calendar-accounts/${id}/refresh`), onSettled: refresh }),
    select: useMutation({ mutationFn: (v: { id: string; enabled: string[] }) => api.put(`/org/${spaceId}/calendar-accounts/${v.id}/calendars`, { enabled: v.enabled }), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: string) => api.delete(`/org/${spaceId}/calendar-accounts/${id}`), onSuccess: refresh }),
  };
}

export function useMyNotifications() {
  return useQuery({ queryKey: ["me", "notifications"], refetchInterval: 60_000, queryFn: () => api.get<{ notifications: UserNotification[] }>("/me/notifications") });
}
export function useMarkMyNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api.post("/me/notifications/read"), onSuccess: () => qc.invalidateQueries({ queryKey: ["me", "notifications"] }) });
}
export function useMyChannels() {
  return useQuery({ queryKey: ["me", "channels"], queryFn: () => api.get<{ channels: UserChannel[] }>("/me/channels") });
}
export function useMyChannelMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["me", "channels"] });
  return {
    save: useMutation({ mutationFn: (v: { kind: string; target: string | null; enabled: boolean }) => api.put(`/me/channels/${v.kind}`, { target: v.target, enabled: v.enabled }), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (kind: string) => api.delete(`/me/channels/${kind}`), onSuccess: refresh }),
    test: useMutation({ mutationFn: (kind: string) => api.post<{ ok: boolean; error?: string }>(`/me/channels/${kind}/test`), onSettled: refresh }),
  };
}

export interface CalendarPrefs { view: "list" | "column" | "grid" | "month"; firstDay: "monday" | "sunday" | "system"; weekNumbers: boolean; engine: "pro" | "classic"; sourceColors: Record<string, string>; hidden: string[] }
export const DEFAULT_CALENDAR_PREFS: CalendarPrefs = { view: "month", firstDay: "monday", weekNumbers: false, engine: "pro", sourceColors: {}, hidden: [] };
export function useCalendarPrefs() {
  return useQuery({ queryKey: ["prefs", "calendar"], queryFn: async () => { const r = await api.get<{ prefs?: Partial<CalendarPrefs> | null }>("/preferences/calendar"); return { ...DEFAULT_CALENDAR_PREFS, ...(r?.prefs ?? {}) } as CalendarPrefs; } });
}
export function useSetCalendarPrefs() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (p: CalendarPrefs) => api.put("/preferences/calendar", p), onSuccess: (_d, p) => qc.setQueryData(["prefs", "calendar"], p) });
}
export const fetchAgenda = (spaceId: string, from: string, to: string) =>
  api.get<{ items: AgendaItem[] }>(`/org/${spaceId}/agenda?from=${from}&to=${to}`).then((r) => r.items ?? []);
