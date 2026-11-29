// Pure helpers for the account clean-up procedure (no Actual Budget access here, so they are unit-testable).
export interface AccountLite { id: string; name: string; balance: number; offbudget: boolean }

export const normalizeAccountName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

// Open accounts that carry the same name once normalised: the same account entered twice (legacy double submit).
export function groupDuplicates<T extends AccountLite>(accounts: T[]): { name: string; accounts: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const a of accounts) { const k = normalizeAccountName(a.name); groups.set(k, [...(groups.get(k) ?? []), a]); }
  return [...groups.values()].filter((g) => g.length > 1).map((g) => ({ name: g[0].name, accounts: g }));
}
