// Container logs are shown to people who may not hold the secrets that applications print by accident. Redaction is a safety net, not a guarantee:
// it masks the usual shapes (key=value secrets, bearer/basic tokens, URL credentials, long hex/base64 blobs after a secret-looking key).
const KEY = "(?:pass(?:word|wd)?|secret|token|api[_-]?key|apikey|auth(?:orization)?|cookie|credential|private[_-]?key|access[_-]?key)";
const RULES: [RegExp, string][] = [
  [new RegExp(`(\\b[\\w.-]*${KEY}[\\w.-]*\\s*[:=]\\s*(?:(?:Bearer|Basic|Token)\\s+)?)("[^"]*"|'[^']*'|[^\\s,;&]+)`, "gi"), "$1[masqué]"],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [masqué]"],
  [/(\b[a-z][a-z0-9+.-]*:\/\/)([^\s/:@]+):([^\s/@]+)@/gi, "$1$2:[masqué]@"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, "[jeton masqué]"],
];
export const MAX_LOG_BYTES = 200_000;
export const clampTail = (n: unknown): number => { const v = Number(n); return Number.isFinite(v) ? Math.max(1, Math.min(500, Math.floor(v))) : 200; };
export function redactLogs(text: string): { text: string; redacted: boolean; truncated: boolean } {
  let truncated = false;
  if (text.length > MAX_LOG_BYTES) { text = text.slice(text.length - MAX_LOG_BYTES); truncated = true; }
  let out = text;
  for (const [re, rep] of RULES) out = out.replace(re, rep);
  return { text: out, redacted: out !== text, truncated };
}
