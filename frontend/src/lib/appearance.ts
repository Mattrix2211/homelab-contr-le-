import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { primaryButtonColors } from "./contrast";

export type ThemeChoice = "system" | "light" | "dark";
export interface Appearance {
  theme: ThemeChoice;
  accent: string; // #rrggbb
  density: "comfortable" | "compact";
  navHidden: string[];
  navOrder: string[];
  /** the 3 modules pinned in the phone bottom bar (empty = automatic: first modules available) */
  mobileNav?: string[];
  /** household the pages default to (UI preference only; permissions are server-side) */
  activeHousehold?: string;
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

// WCAG relative luminance: dark text on light accents, white text on dark accents
function onAccent(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#ffffff";
  const ch = [0, 2, 4].map((i) => { const v = parseInt(m[1].slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const L = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  // pick whichever of white / near-black gives the higher WCAG contrast ratio against the accent
  const dark = 0.0045; // luminance of #0b0f14
  return (L + 0.05) / (dark + 0.05) >= 1.05 / (L + 0.05) ? "#0b0f14" : "#ffffff";
}

export function applyAppearance(a: Appearance) {
  const root = document.documentElement;
  root.setAttribute("data-theme", resolveTheme(a.theme));
  root.setAttribute("data-density", a.density);
  root.style.setProperty("--accent", a.accent);
  root.style.setProperty("--color-on-accent", onAccent(a.accent)); // readable text on accent surfaces (switch, today cell…) whatever the chosen accent
  const pb = primaryButtonColors(a.accent);                           // shared primary button: AA contrast at rest/hover for any accent, both themes
  root.style.setProperty("--btn-primary-bg", pb.bg); root.style.setProperty("--btn-primary-hover", pb.hover); root.style.setProperty("--btn-primary-fg", pb.fg);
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
