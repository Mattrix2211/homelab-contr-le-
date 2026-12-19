// SIMULATOR of the Prometheus HTTP API subset Squale reads (/api/v1/query, /api/v1/query_range). Deterministic synthetic series.
// It is NOT Prometheus: it only lets the recette render history sparklines through the real routes.
import http from "node:http";
const port = Number(process.argv[2] ?? 3109);
const series = (q, start, end, step) => {
  const base = /mem|ram/i.test(q) ? 62 : 28, amp = /mem|ram/i.test(q) ? 6 : 14, ph = q.length % 7, out = [];
  for (let t = start, i = 0; t <= end; t += step, i++) out.push([t, String(Math.max(1, Math.min(99, base + amp * Math.sin(i / 4 + ph) + (i % 5) * 0.8)).toFixed(2))]);
  return out;
};
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x"); const q = u.searchParams.get("query") ?? ""; const j = (b) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
  if (u.pathname === "/api/v1/query_range") return j({ status: "success", data: { resultType: "matrix", result: [{ metric: {}, values: series(q, Number(u.searchParams.get("start")), Number(u.searchParams.get("end")), Number(u.searchParams.get("step"))) }] } });
  if (u.pathname === "/api/v1/query") return j({ status: "success", data: { resultType: "vector", result: [{ metric: {}, value: [Math.floor(Date.now() / 1000), "30"] }] } });
  res.writeHead(404); res.end();
}).listen(port, "127.0.0.1");
