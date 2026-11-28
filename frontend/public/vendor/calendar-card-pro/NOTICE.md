# Calendar Card Pro — vendored build

- Project: Calendar Card Pro by Alex Pfau — https://github.com/alexpfau/calendar-card-pro
- Version: 6.1.0 (upstream commit 252ba40), MIT License (see LICENSE in this folder).
- Third-party notices of the upstream project (lit — BSD-3-Clause, dayjs — MIT, @mdi/js — Apache-2.0, Home Assistant frontend — Apache-2.0) apply to this bundle; see https://github.com/alexpfau/calendar-card-pro/blob/main/NOTICE
- Built unmodified with `npm ci && npm run build` (rollup) from the upstream tag; file: calendar-card-pro.js — sha256 3ca65405a157ada4ffa66cbcfdc17ce41faa14d9d1714da1c9ae28d34da53d3f
- Master Dashboard does NOT fork it: the bundle is loaded as a Web Component and decoupled from Home Assistant by an adapter
  (frontend/src/calendar/*: a minimal `hass` object backed by Master Dashboard's own agenda API, and minimal `ha-card` / `ha-icon` /
  `ha-ripple` elements). All data, permissions, reminders and automations remain Master Dashboard's.
- Update: rebuild upstream at the new version, replace the file, update this notice, re-run tests/e2e/calendar.spec.ts.
