/** French agreement: 0 and 1 are singular. `plural("alerte critique", 2)` -> "alertes critiques" is NOT guessed: pass both forms. */
export const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
/** "+ 3 autres" / "+ 1 autre" */
export const moreText = (n: number) => `+ ${n} ${n > 1 ? "autres" : "autre"}`;
