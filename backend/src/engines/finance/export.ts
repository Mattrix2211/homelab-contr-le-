// CSV export of transactions (Excel-friendly: UTF-8 BOM, ';' separator, decimal comma, ISO dates).
export interface ExportRow { account: string; date: string; payee: string; category: string; notes: string; amount: number; kind: "dépense" | "revenu" | "virement" | "solde initial" }

const cell = (v: string) => {
  // neutralise spreadsheet formula injection from imported labels, then quote when needed
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const euros = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

export function toCsv(rows: ExportRow[]): string {
  const head = ["Compte", "Date", "Libellé", "Catégorie", "Notes", "Montant (€)", "Type"];
  const body = rows.map((r) => [r.account, r.date, r.payee, r.category, r.notes, euros(r.amount), r.kind].map((c) => cell(String(c))).join(";"));
  return "﻿" + [head.join(";"), ...body].join("\r\n") + "\r\n";
}
