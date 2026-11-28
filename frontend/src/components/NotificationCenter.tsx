import { useMemo, useState } from "react";
import { useEvents, useNotificationsLastSeen, useMarkNotificationsSeen } from "../api/hooks";
import { formatRelativeTime } from "../lib/format";
import { Link } from "react-router-dom";
import { useMarkMyNotificationsRead, useMyNotifications } from "../api/calendar";

export function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const { data: eventsData } = useEvents(30);
  const { data: lastSeenData } = useNotificationsLastSeen();
  const markSeen = useMarkNotificationsSeen();
  const { data: mine } = useMyNotifications();
  const markMine = useMarkMyNotificationsRead();
  const personal = mine?.notifications ?? [];
  const personalUnread = personal.filter((n) => !n.readAt).length;

  const events = eventsData?.events ?? [];
  const lastSeenAt = lastSeenData?.lastSeenAt;

  const unreadCount = useMemo(() => {
    if (!lastSeenAt) return events.length;
    const cutoff = new Date(lastSeenAt.endsWith("Z") ? lastSeenAt : `${lastSeenAt}Z`).getTime();
    return events.filter((e) => new Date(e.created_at.endsWith("Z") ? e.created_at : `${e.created_at}Z`).getTime() > cutoff).length;
  }, [events, lastSeenAt]);
  const totalUnread = unreadCount + personalUnread;

  function toggle() {
    setOpen((v) => {
      const next = !v;
      if (next && unreadCount > 0) markSeen.mutate();
      if (next && personalUnread > 0) markMine.mutate();
      return next;
    });
  }

  return (
    <div style={{ position: "relative" }}>
      <button className="btn btn--ghost btn--sm" onClick={toggle} aria-label="Notifications">
        🔔{totalUnread > 0 && <span style={{ marginLeft: 4, color: "var(--color-amber)" }}>{totalUnread}</span>}
      </button>
      {open && (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 90 }} onClick={() => setOpen(false)} />
          <div
            className="card"
            style={{
              position: "absolute",
              right: 0,
              top: "calc(100% + 8px)",
              width: 340,
              maxHeight: 400,
              overflowY: "auto",
              zIndex: 91,
              padding: 8,
            }}
          >
            {personal.length > 0 && (
              <div className="row-list" style={{ marginBottom: 8 }}>
                {personal.slice(0, 8).map((n) => (
                  <div className="row" key={n.id} style={{ opacity: n.readAt ? 0.7 : 1 }}>
                    <span className="row__primary">
                      {n.link ? <Link to={n.link} onClick={() => setOpen(false)}>{n.title}</Link> : n.title}
                      <div className="row__secondary">{n.body} · {formatRelativeTime(n.createdAt)}</div>
                    </span>
                  </div>
                ))}
              </div>
            )}
            {events.length === 0 && personal.length > 0 ? null : events.length === 0 ? (
              <div className="empty-state" style={{ padding: 24 }}>Rien pour le moment</div>
            ) : (
              <div className="row-list">
                {events.slice(0, 20).map((e) => (
                  <div className="row" key={e.id}>
                    <span className="row__primary">
                      {e.message}
                      <div className="row__secondary">{formatRelativeTime(e.created_at)}</div>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
