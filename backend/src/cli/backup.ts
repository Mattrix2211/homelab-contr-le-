// Operator CLI around the EXISTING backup engine (used by scripts/update.sh and scripts/rollback.sh), run inside the backend container:
//   printf %s "$PASSPHRASE" | node dist/cli/backup.js create            -> prints the archive name
//   printf %s "$PASSPHRASE" | node dist/cli/backup.js verify <name>      -> full checks, stages nothing
//   printf %s "$PASSPHRASE" | node dist/cli/backup.js stage  <name>      -> stages the restore (applied at the next backend start, previous state kept)
//   node dist/cli/backup.js list | pending | cancel
// The passphrase only ever comes from stdin (never argv/env).
import { readFileSync } from "node:fs";
import { createBackup, listBackups, pendingRestore, cancelStagedRestore, stageRestore, isSafeName } from "../engines/systemBackup.js";

const [cmd, name] = process.argv.slice(2);
const pass = () => readFileSync(0, "utf8").trim();
const fail = (e: unknown): never => { console.error(`error: ${e instanceof Error ? e.message : String(e)}`); process.exit(1); };

try {
  if (cmd === "create") { const r = await createBackup(pass()); console.log(r.name); }
  else if (cmd === "verify" || cmd === "stage") {
    if (!name || !isSafeName(name)) fail("invalid_name");
    const r = await stageRestore(name!, pass(), { dryRun: cmd === "verify" });
    console.log(JSON.stringify({ ok: true, staged: cmd === "stage", ...r }));
  }
  else if (cmd === "list") console.log(JSON.stringify(listBackups()));
  else if (cmd === "pending") console.log(pendingRestore() ? "yes" : "no");
  else if (cmd === "cancel") { cancelStagedRestore(); console.log("cancelled"); }
  else fail("usage: backup.js create|verify <name>|stage <name>|list|pending|cancel");
} catch (e) { fail(e); }
process.exit(0);
