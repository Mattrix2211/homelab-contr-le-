// Loan amortisation and savings-goal maths (pure, unit-tested). Amounts in integer cents.

export interface LoanInput {
  principalCents: number;
  annualRatePct: number;
  months: number;
  startDate: string; // YYYY-MM-DD of the first payment month
}

export interface LoanSummary {
  monthlyPaymentCents: number;
  totalInterestCents: number;
  totalCostCents: number;
  paymentsDone: number;
  remainingCents: number;
  endDate: string;
}

export function monthlyPayment(principal: number, annualRatePct: number, months: number): number {
  if (months <= 0) return 0;
  const r = annualRatePct / 100 / 12;
  if (r === 0) return Math.round(principal / months);
  return Math.round((principal * r) / (1 - Math.pow(1 + r, -months)));
}

export function summarizeLoan(l: LoanInput, today = new Date()): LoanSummary {
  const pay = monthlyPayment(l.principalCents, l.annualRatePct, l.months);
  const r = l.annualRatePct / 100 / 12;
  const start = new Date(l.startDate + "T00:00:00Z");
  const elapsed = Math.max(0, Math.min(l.months, (today.getUTCFullYear() - start.getUTCFullYear()) * 12 + (today.getUTCMonth() - start.getUTCMonth()) + (today.getUTCDate() >= start.getUTCDate() ? 1 : 0)));
  let balance = l.principalCents;
  let interest = 0;
  let remaining = l.principalCents;
  for (let k = 1; k <= l.months; k++) {
    const i = Math.round(balance * r);
    const principalPart = k === l.months ? balance : pay - i; // last payment clears rounding drift
    interest += i;
    balance -= principalPart;
    if (k === elapsed) remaining = balance;
  }
  if (elapsed === 0) remaining = l.principalCents;
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + l.months - 1, start.getUTCDate()));
  return {
    monthlyPaymentCents: pay, totalInterestCents: interest, totalCostCents: l.principalCents + interest,
    paymentsDone: elapsed, remainingCents: Math.max(0, remaining), endDate: end.toISOString().slice(0, 10),
  };
}

export interface SavingsInput {
  targetCents: number;
  currentCents: number;
  deadline: string | null; // YYYY-MM-DD
}

export function savingsProgress(s: SavingsInput, today = new Date()) {
  const pct = s.targetCents > 0 ? Math.min(100, Math.max(0, Math.round((s.currentCents / s.targetCents) * 100))) : 0;
  const missing = Math.max(0, s.targetCents - s.currentCents);
  let monthlyNeededCents: number | null = null;
  if (s.deadline && missing > 0) {
    const d = new Date(s.deadline + "T00:00:00Z");
    const months = Math.max(1, (d.getUTCFullYear() - today.getUTCFullYear()) * 12 + (d.getUTCMonth() - today.getUTCMonth()));
    monthlyNeededCents = Math.ceil(missing / months);
  }
  return { pct, missingCents: missing, monthlyNeededCents };
}
