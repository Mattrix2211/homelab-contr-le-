import type { Format } from "../types";
export interface WidgetProps { settings: Record<string, unknown>; format: Format; /** grid width in columns on desktop, 12 on a phone */ cols: number }
export const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
export const str = (v: unknown) => (typeof v === "string" ? v : undefined);
