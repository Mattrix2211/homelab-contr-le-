// B3-03 dashboard configuration model (schema version 1). The config stores only ids and display settings:
// no resource name/address/business value ever lands here (they are resolved at render time through the filtered APIs).
import { z } from "zod";

export const SCHEMA_VERSION = 1;
export const MAX_DASHBOARDS_PER_USER = 20;
export const MAX_ITEMS_PER_DASHBOARD = 40;
export const GRID_COLS = 12;

export const TARGETS = ["home", "homelab"] as const;
export type Target = (typeof TARGETS)[number];

export const FORMATS = ["compact", "standard", "detail"] as const;
export type Format = (typeof FORMATS)[number];
export const EMPTY_POLICIES = ["show", "reduce", "hide"] as const;

const id = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/);

export const itemSchema = z.object({
  id,
  type: z.string().min(1).max(40),
  format: z.enum(FORMATS).default("standard"),
  settings: z.record(z.string().max(40), z.unknown()).default({}),
  empty: z.enum(EMPTY_POLICIES).optional(),
}).strict();

export const desktopCellSchema = z.object({
  i: id,
  x: z.number().int().min(0).max(GRID_COLS - 1),
  y: z.number().int().min(0).max(500),
  w: z.number().int().min(1).max(GRID_COLS),
  h: z.union([z.literal("auto"), z.number().int().min(1).max(60)]),
  hidden: z.boolean().default(false),
}).strict();

export const mobileCellSchema = z.object({
  i: id,
  order: z.number().int().min(0).max(1000),
  format: z.enum(FORMATS).optional(),
  hidden: z.boolean().default(false),
}).strict();

export const configSchema = z.object({
  schema: z.literal(SCHEMA_VERSION),
  items: z.array(itemSchema).max(MAX_ITEMS_PER_DASHBOARD),
  layouts: z.object({
    desktop: z.array(desktopCellSchema).max(MAX_ITEMS_PER_DASHBOARD),
    mobile: z.array(mobileCellSchema).max(MAX_ITEMS_PER_DASHBOARD),
  }).strict(),
}).strict().superRefine((c, ctx) => {
  const ids = new Set<string>();
  for (const it of c.items) {
    if (ids.has(it.id)) ctx.addIssue({ code: "custom", message: `duplicate item id ${it.id}` });
    ids.add(it.id);
  }
  for (const [key, cells] of [["desktop", c.layouts.desktop], ["mobile", c.layouts.mobile]] as const) {
    const seen = new Set<string>();
    for (const cell of cells) {
      if (!ids.has(cell.i)) ctx.addIssue({ code: "custom", message: `${key} layout references unknown item ${cell.i}` });
      if (seen.has(cell.i)) ctx.addIssue({ code: "custom", message: `${key} layout repeats item ${cell.i}` });
      seen.add(cell.i);
    }
  }
});
export type DashboardConfig = z.infer<typeof configSchema>;
export type DashboardItem = z.infer<typeof itemSchema>;
export type DesktopCell = z.infer<typeof desktopCellSchema>;
export type MobileCell = z.infer<typeof mobileCellSchema>;

export const emptyConfig = (): DashboardConfig => ({ schema: SCHEMA_VERSION, items: [], layouts: { desktop: [], mobile: [] } });

/** Complete the layouts so that every item has one cell per device (an item missing from a layout is appended, never dropped). */
export function normalizeLayouts(c: DashboardConfig): DashboardConfig {
  const desktop = [...c.layouts.desktop];
  const mobile = [...c.layouts.mobile];
  let bottom = desktop.reduce((m, d) => Math.max(m, d.y + (d.h === "auto" ? 6 : d.h)), 0);
  let order = mobile.reduce((m, d) => Math.max(m, d.order + 1), 0);
  for (const it of c.items) {
    if (!desktop.some((d) => d.i === it.id)) { desktop.push({ i: it.id, x: 0, y: bottom, w: 6, h: "auto", hidden: false }); bottom += 6; }
    if (!mobile.some((d) => d.i === it.id)) mobile.push({ i: it.id, order: order++, hidden: false });
  }
  return { ...c, layouts: { desktop, mobile } };
}

export const nameSchema = z.string().trim().min(1).max(40);
