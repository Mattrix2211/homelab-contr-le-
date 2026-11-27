import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";

export type ThemeChoice = "system" | "light" | "dark";
export interface Appearance {
  theme: ThemeChoice;
  accent: string; // #rrggbb
  density: "comfortable" | "compact";
  navHidden: string[];
  navOrder: string[];
}

export const DEFAULT_APPEARANCE: Appearance = {
  theme: "system",
  accent: "#00b4d8",
  density: "comfortable",
  navHidden: [],
  navOrder: [],
};

export const ACCENT_PRESETS = ["#00b4d8", "#6366f1", "#10b981", "#f59e0b", "#ec4899", "#ef4444"];

const STORAGE_KEY = "md.appearance";

export function resolveTheme(choice: ThemeChoice): "light" | "dark" {
  if (choice !== "system") return choice;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyAppearance(a: Appearance) {
  const root = document.documentElement;
  root.setAttribute("data-theme", resolveTheme(a.theme));
  root.setAttribute("data-density", a.density);
  root.style.setProperty("--accent", a.accent);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ theme: a.theme, accent: a.accent, density: a.density }));
  } catch {
    /* private mode: appearance still applies for this page view */
  }
}

export function useAppearance(): Appearance {
  const { data } = useQuery({
    queryKey: ["preferences", "appearance"],
    queryFn: () => api.get<{ appearance: Partial<Appearance> | null }>("/preferences/appearance"),
  });
  return { ...DEFAULT_APPEARANCE, ...(data?.appearance ?? {}) };
}

export function useSetAppearance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: Appearance) => api.put("/preferences/appearance", a),
    // Apply instantly; the server copy follows.
    onMutate: (a) => {
      qc.setQueryData(["preferences", "appearance"], { appearance: a });
      applyAppearance(a);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["preferences", "appearance"] }),
  });
}

// Mounted once in the shell: applies the saved appearance and follows the OS
// theme while the choice is "system".
export function useApplyAppearance() {
  const a = useAppearance();
  useEffect(() => {
    applyAppearance(a);
    if (a.theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyAppearance(a);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [a.theme, a.accent, a.density]);
}
