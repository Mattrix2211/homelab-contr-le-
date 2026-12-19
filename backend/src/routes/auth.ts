import { randomBytes } from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { env } from "../config/env.js";
import { sessionsRepo, usersRepo, auditRepo } from "../db/repo.js";
import { emitRevocation } from "../engines/revocation.js";
import { clearSessionCookie, issueSessionCookie, requireAuth } from "../middleware/auth.js";

import { hasTechAccess, canViewResourceAlerts } from "../engines/authz.js";
/** What the interface needs to know about the technical side, computed server-side. */
const techFlags = (u: { id: string; role: any; tech_scope: any; alerts_view?: number }) => ({ techAccess: hasTechAccess(u), alertsView: canViewResourceAlerts(u) });
export const authRouter = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "too_many_attempts" },
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post("/login", loginLimiter, (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "invalid_input" });
  }
  const { email, password } = parsed.data;

  const user = usersRepo.findByEmail(email);
  const valid = user ? bcrypt.compareSync(password, user.password_hash) : false;

  if (!user || !valid) {
    auditRepo.record({
      userId: null,
      userDisplayName: email,
      action: "auth.login",
      target: "cockpit",
      result: "denied",
      error: "invalid_credentials",
    });
    return res.status(401).json({ error: "invalid_credentials" });
  }

  // Same browser, another account: the session the browser still presents
  // is ended server-side so it can never be reused or leak across accounts.
  if (req.auth) {
    sessionsRepo.delete(req.auth.session.id);
    emitRevocation({ sessionId: req.auth.session.id });
  }

  const csrfToken = randomBytes(24).toString("hex");
  const session = sessionsRepo.create(user.id, csrfToken, req.get("user-agent"), env.sessionTtlHours);
  issueSessionCookie(res, session.id, env.sessionTtlHours);
  usersRepo.touchLogin(user.id);

  auditRepo.record({
    userId: user.id,
    userDisplayName: user.display_name,
    action: "auth.login",
    target: "cockpit",
    result: "success",
  });

  res.json({
    user: { id: user.id, email: user.email, role: user.role, displayName: user.display_name, techScope: user.tech_scope, ...techFlags(user) },
    csrfToken,
  });
});

const passwordLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: "too_many_attempts" } });
const passwordSchema = z.object({ current: z.string().min(1), next: z.string().min(12).max(200) });

// A signed-in user changes THEIR OWN password: needs the current one, ends every other session (a stolen session must not survive).
authRouter.post("/password", requireAuth, passwordLimiter, (req, res) => {
  const parsed = passwordSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "weak_password" });
  const user = req.auth!.user;
  const full = usersRepo.findById(user.id);
  if (!full || !bcrypt.compareSync(parsed.data.current, full.password_hash)) {
    auditRepo.record({ userId: user.id, userDisplayName: user.display_name, action: "auth.password", target: "self", result: "error", error: "wrong_current" });
    return res.status(400).json({ error: "wrong_password" });
  }
  if (parsed.data.next === parsed.data.current) return res.status(400).json({ error: "same_password" });
  usersRepo.setPassword(user.id, bcrypt.hashSync(parsed.data.next, 12));
  const others = sessionsRepo.otherIds(user.id, req.auth!.session.id);
  for (const id of others) { sessionsRepo.delete(id); emitRevocation({ sessionId: id }); }
  auditRepo.record({ userId: user.id, userDisplayName: user.display_name, action: "auth.password", target: "self", params: { otherSessionsEnded: others.length }, result: "success" });
  res.json({ ok: true, otherSessionsEnded: others.length });
});

authRouter.post("/logout", requireAuth, (req, res) => {
  if (req.auth) {
    sessionsRepo.delete(req.auth.session.id);
    emitRevocation({ sessionId: req.auth.session.id });
    auditRepo.record({
      userId: req.auth.user.id,
      userDisplayName: req.auth.user.display_name,
      action: "auth.logout",
      target: "cockpit",
      result: "success",
    });
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get("/me", (req, res) => {
  if (!req.auth) return res.status(401).json({ error: "unauthenticated" });
  res.json({
    user: {
      id: req.auth.user.id,
      email: req.auth.user.email,
      role: req.auth.user.role,
      displayName: req.auth.user.display_name,
      techScope: req.auth.user.tech_scope,
      ...techFlags(req.auth.user),
    },
    csrfToken: req.auth.session.csrf_token,
  });
});
