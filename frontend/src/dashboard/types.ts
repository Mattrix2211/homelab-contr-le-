// Mirrors backend/src/engines/dashboards/model.ts (types are hand-duplicated between packages, see CLAUDE.md).
export type Target = "home" | "homelab";
export type Format = "compact" | "standard" | "detail";
export type EmptyPolicy = "show" | "reduce" | "hide";
export type Device = "desktop" | "mobile";
export interface DashboardItem { id: string; type: string; format: Format; settings: Record<string, unknown>; empty?: EmptyPolicy }
export interface DesktopCell { i: string; x: number; y: number; w: number; h: number | "auto"; hidden: boolean }
export interface MobileCell { i: string; order: number; format?: Format; hidden: boolean }
export interface DashboardConfig { schema: 1; items: DashboardItem[]; layouts: { desktop: DesktopCell[]; mobile: MobileCell[] } }
export interface DashboardSummary { id: string; target: Target; name: string; position: number; isDefault: boolean; version: number }
export type Blocked = "type_unavailable" | "module_disabled" | "resource_unavailable";
export interface DashboardDetail { dashboard: DashboardSummary & { config: DashboardConfig }; blocked: Record<string, Blocked> }
export interface TemplateSummary { id: string; title: string; description: string; widgets: number }
export interface CatalogWidget { type: string; title: string; category: string; defaultFormat: Format; empty: EmptyPolicy }
export const MAX_ITEMS = 40;
export const GRID_COLS = 12;
