// Connects the CalDAV SIMULATOR (scripts/demo/fake-caldav.mjs, port 3104) to the admin's private space.
export default async ({ call }) => {
  const spaces = (await call("GET", "/org/spaces")).json.spaces;
  const priv = spaces.find((s) => s.kind === "private")?.spaceId;
  if (!priv) return;
  const existing = (await call("GET", `/org/${priv}/calendar-accounts`)).json.accounts;
  if (existing.length === 0) {
    await call("POST", `/org/${priv}/calendar-accounts`, { name: "iCloud (démo)", serverUrl: process.env.CALDAV_URL ?? "http://127.0.0.1:3104", username: "alice@icloud.example", password: "app-specific-pass" });
  }
};
