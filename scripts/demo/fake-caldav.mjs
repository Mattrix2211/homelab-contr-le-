// SIMULATOR of a CalDAV server (principal discovery, calendar home, calendar list, calendar-query REPORT).
// NOT iCloud: passing against it does not qualify the Apple Calendar integration.
import http from "node:http";

const ics = (uid, summary, start, end, extra = "") => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//fake//EN\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${summary}\r\n${start}\r\n${end}\r\n${extra}END:VEVENT\r\nEND:VCALENDAR\r\n`;
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, "");
const at = (offsetDays, hour) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + offsetDays); d.setUTCHours(hour, 0, 0, 0); return d; };
const dt = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");

export function createFakeCaldav({ user = "alice@icloud.example", password = "app-specific-pass" } = {}) {
  const calendars = [
    { path: "/calendars/u/perso/", name: "Personnel", color: "#34c759", events: [
      ics("p1", "Dentiste", `DTSTART:${dt(at(2, 8))}`, `DTEND:${dt(at(2, 9))}`),
      ics("p2", "Anniversaire de Camille", `DTSTART;VALUE=DATE:${ymd(at(9, 0))}`, `DTEND;VALUE=DATE:${ymd(at(10, 0))}`),
      ics("p3", "Yoga", `DTSTART:${dt(at(-14, 18))}`, `DTEND:${dt(at(-14, 19))}`, "RRULE:FREQ=WEEKLY;COUNT=12\r\n"),
    ] },
    { path: "/calendars/u/famille/", name: "Famille", color: "#0a84ff", events: [
      ics("f1", "Dîner chez les parents", `DTSTART:${dt(at(5, 18))}`, `DTEND:${dt(at(5, 22))}`),
      ics("f2", "Réunion école", `DTSTART:${dt(at(7, 17))}`, `DTEND:${dt(at(7, 18))}`),
    ] },
  ];
  const state = { calls: [] };
  const ms = (body) => `<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:ic="http://apple.com/ns/ical/">${body}</d:multistatus>`;
  const resp = (href, props) => `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://x");
      state.calls.push(`${req.method} ${url.pathname}`);
      const auth = Buffer.from((req.headers.authorization ?? "").replace("Basic ", ""), "base64").toString();
      if (auth !== `${self.user}:${self.password}`) { res.writeHead(401, { "www-authenticate": 'Basic realm="fake"' }); return res.end(); }
      const send = (code, xml) => { res.writeHead(code, { "content-type": "application/xml; charset=utf-8" }); res.end(xml); };
      const p = url.pathname;
      if (req.method === "PROPFIND") {
        if (p === "/") return send(207, ms(resp("/", "<d:current-user-principal><d:href>/principals/u/</d:href></d:current-user-principal>")));
        if (p === "/principals/u/") return send(207, ms(resp(p, "<c:calendar-home-set><d:href>/calendars/u/</d:href></c:calendar-home-set><d:displayname>u</d:displayname>")));
        if (p === "/calendars/u/") {
          return send(207, ms(resp(p, "<d:resourcetype><d:collection/></d:resourcetype>") + calendars.map((c) => resp(c.path,
            `<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>${c.name}</d:displayname><ic:calendar-color>${c.color}</ic:calendar-color><cs:getctag>ctag-1</cs:getctag><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>`)).join("")));
        }
        res.writeHead(404); return res.end();
      }
      if (req.method === "REPORT") {
        const cal = calendars.find((c) => c.path === p);
        if (!cal) { res.writeHead(404); return res.end(); }
        return send(207, ms(cal.events.map((e, i) => resp(`${cal.path}e${i}.ics`, `<d:getetag>"e${i}"</d:getetag><c:calendar-data>${e.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</c:calendar-data>`)).join("")));
      }
      res.writeHead(404); res.end();
    });
  });
  const self = { server, state, user, password }; // mutable on purpose: tests rotate the password to simulate a revoked app password
  return self;
}
export async function listen(server) { await new Promise((r) => server.listen(0, "127.0.0.1", r)); return `http://127.0.0.1:${server.address().port}`; }
if (process.argv[1]?.endsWith("fake-caldav.mjs")) { const f = createFakeCaldav(); f.server.listen(3104, "127.0.0.1"); console.log("fake caldav http://127.0.0.1:3104 user alice@icloud.example pass app-specific-pass"); }
