// Bank statement CSV -> normalised rows. Pure functions (unit-tested).
// No bank-sync dependency: statements are imported from files.

import { createHash } from "node:crypto";

export interface CsvMapping {
  dateCol: number;
  dateFormat: "DMY" | "YMD" | "MDY";
  amountMode: "single" | "split";
  amountCol?: number; // signed amount
  debitCol?: number; // split mode: money out (positive numbers)
  creditCol?: number; // split mode: money in
  labelCol: number;
  notesCol?: number;
  decimal: "," | ".";
  hasHeader: boolean;
}

export interface ParsedRow {
  date: string; // YYYY-MM-DD
  amount: number; // integer cents, negative = expense
  payee: string;
  notes: string;
  importedId: string;
}

export function detectDelimiter(text: string): string {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = [";", "\t", ","].map((d) => [d, first.split(d).length - 1] as const);
  return counts.sort((a, b) => b[1] - a[1])[0][1] > 0 ? counts.sort((a, b) => b[1] - a[1])[0][0] : ",";
}

export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const src = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

export function parseAmountCents(raw: string, decimal: "," | "."): number | null {
  let s = raw.trim().replace(/[\s €$£]/g, "");
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
  if (s.startsWith("-")) { negative = !negative; s = s.slice(1); } else if (s.startsWith("+")) s = s.slice(1);
  const thousands = decimal === "," ? "." : ",";
  s = s.split(thousands).join("");
  if (decimal === ",") s = s.replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(parseFloat(s) * 100);
  return negative ? -cents : cents;
}

export function parseDate(raw: string, fmt: CsvMapping["dateFormat"]): string | null {
  const m = raw.trim().match(/^(\d{1,4})[/.\-](\d{1,2})[/.\-](\d{1,4})/);
  if (!m) return null;
  let y: number, mo: number, d: number;
  if (fmt === "YMD") [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if (fmt === "DMY") [d, mo, y] = [+m[1], +m[2], +m[3]];
  else [mo, d, y] = [+m[1], +m[2], +m[3]];
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

export interface ParseResult {
  rows: ParsedRow[];
  errors: { line: number; reason: string }[];
}

export function mapRows(table: string[][], m: CsvMapping): ParseResult {
  const body = m.hasHeader ? table.slice(1) : table;
  const rows: ParsedRow[] = [];
  const errors: ParseResult["errors"] = [];
  const seen = new Map<string, number>();
  body.forEach((cells, idx) => {
    const line = idx + 1 + (m.hasHeader ? 1 : 0);
    const date = parseDate(cells[m.dateCol] ?? "", m.dateFormat);
    if (!date) return void errors.push({ line, reason: "date_invalid" });
    let amount: number | null;
    if (m.amountMode === "single") amount = parseAmountCents(cells[m.amountCol ?? -1] ?? "", m.decimal);
    else {
      const debit = parseAmountCents(cells[m.debitCol ?? -1] ?? "", m.decimal);
      const credit = parseAmountCents(cells[m.creditCol ?? -1] ?? "", m.decimal);
      amount = debit === null && credit === null ? null : Math.abs(credit ?? 0) - Math.abs(debit ?? 0);
    }
    if (amount === null) return void errors.push({ line, reason: "amount_invalid" });
    const payee = (cells[m.labelCol] ?? "").trim().replace(/\s+/g, " ");
    const base = `${date}|${amount}|${payee}`;
    // Identical rows inside one file are legitimate (two coffees): number them,
    // so re-importing the same file produces the same ids and is a no-op.
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    rows.push({
      date, amount, payee, notes: m.notesCol === undefined ? "" : (cells[m.notesCol] ?? "").trim(),
      importedId: createHash("sha1").update(`${base}|${n}`).digest("hex").slice(0, 24),
    });
  });
  return { rows, errors };
}
