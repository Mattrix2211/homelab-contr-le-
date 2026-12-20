import { notificationChannelsRepo, type NotificationChannelRow, type Severity } from "../db/repo.js";
import { callService } from "./homeassistant.js";

const SEVERITY_RANK: Record<Severity, number> = { info: 1, warning: 2, critical: 3 };
const SEVERITY_LABEL: Record<Severity, string> = { info: "INFO", warning: "AVERTISSEMENT", critical: "CRITIQUE" };

async function sendDiscord(webhookUrl: string, severity: Severity, source: string, message: string): Promise<void> {
  const prefix = severity === "critical" ? "🔴" : severity === "warning" ? "🟠" : "ℹ️";
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: `${prefix} **${SEVERITY_LABEL[severity]}** — ${message} _(${source})_` }),
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  // A non-2xx answer (revoked webhook, rate limit) is a failed delivery.
  if (!res.ok) throw new Error(`discord_http_${res.status}`);
}

async function sendHomeAssistant(notifyService: string, severity: Severity, message: string): Promise<void> {
  // notify.<notifyService>, e.g. notify.mobile_app_matthis_phone - this is
  // how a HomeLab cockpit reaches a phone without standing up its own push
  // infrastructure (section 25's "notification mobile").
  await callService("notify", notifyService, {
    title: `HomeLab — ${SEVERITY_LABEL[severity]}`,
    message,
  });
}

async function sendToChannel(channel: NotificationChannelRow, severity: Severity, source: string, message: string): Promise<void> {
  if (channel.kind === "discord") {
    await sendDiscord(channel.target, severity, source, message);
  } else if (channel.kind === "homeassistant") {
    await sendHomeAssistant(channel.target, severity, message);
  } else {
    throw new Error("unknown_channel_kind");
  }
}

/** Returns how many channels were targeted (the delivery itself is fire-and-forget). */
export function dispatchAlert(input: { severity: "warning" | "critical"; source: string; message: string }): number {
  const channels = notificationChannelsRepo.listEnabled().filter(
    (c) => SEVERITY_RANK[input.severity] >= SEVERITY_RANK[c.min_severity]
  );
  for (const channel of channels) {
    // Fire-and-forget for alerts, but a failure is logged, never silent.
    sendToChannel(channel, input.severity, input.source, input.message).catch((err) => {
      console.error(`[notifications] failed to send via ${channel.kind}/${channel.id}`, err instanceof Error ? err.message : err);
    });
  }
  return channels.length;
}

// Rejects on any delivery failure so the admin UI never shows a false success.
export async function sendTestNotification(channel: NotificationChannelRow): Promise<void> {
  await sendToChannel(channel, "info", "administration", "Notification de test de Squale.");
}
