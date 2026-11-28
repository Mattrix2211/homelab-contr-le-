import { env } from "../config/env.js";
import { applyPendingRestore } from "./restore.js";

// Side-effect module: imported first by index.ts so the swap happens before db/client.ts opens SQLite.
applyPendingRestore(env.dbPath);
