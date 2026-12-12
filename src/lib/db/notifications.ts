import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Actor } from "./repository";
import { database } from "./sqlite";

export type NoticeKind = "shared_reply" | "private_reply" | "status" | "assignment" | "link" | "resolution" | "reopened" | "declined" | "more_evidence" | "inspection";
export type TrackingNotice = {
  id: string; reportId: string; ticket: string; kind: NoticeKind; value: string | null; at: string; unread: number;
};

export function notifyReport(db: DatabaseSync, report: string, source: string, kind: NoticeKind, value: string | null, at: string,
  incident: string | null = null) {
  db.prepare(`INSERT OR IGNORE INTO notifications(id, user_id, report_id, incident_id, source, kind, value, created_at)
    SELECT ?, reporter_id, id, ?, ?, ?, ?, ? FROM reports WHERE id = ?`)
    .run(randomUUID(), incident, source, kind, value, at, report);
}

export function notifyIncident(db: DatabaseSync, incident: string, source: string, kind: NoticeKind, value: string | null, at: string) {
  const members = db.prepare(`SELECT r.id FROM reports r JOIN subscriptions s
    ON s.user_id = r.reporter_id AND s.incident_id = r.incident_id WHERE r.incident_id = ?`).all(incident);
  for (const { id } of members) notifyReport(db, String(id), source, kind, value, at, incident);
}

const visible = `n.user_id = ? AND r.reporter_id = ?
  AND (n.incident_id IS NULL OR n.incident_id = r.incident_id)`;

export function notifications(actor: Actor) {
  if (actor.role !== "citizen") return { unread: 0, items: [] };
  const db = database();
  const items = db.prepare(`SELECT n.id, n.report_id AS reportId, i.public_ticket AS ticket, n.kind, n.value, n.created_at AS at,
      n.read_at IS NULL AS unread
    FROM notifications n JOIN reports r ON r.id = n.report_id JOIN incidents i ON i.id = r.incident_id
    WHERE ${visible} ORDER BY n.created_at DESC, n.rowid DESC LIMIT 30`).all(actor.id, actor.id) as TrackingNotice[];
  const unread = Number(db.prepare(`SELECT count(*) AS n FROM notifications n JOIN reports r ON r.id = n.report_id
    WHERE ${visible} AND n.read_at IS NULL`).get(actor.id, actor.id)?.n ?? 0);
  return { items, unread };
}

export function readNotification(actor: Actor, id: string) {
  if (actor.role !== "citizen") return null;
  const db = database();
  const at = new Date().toISOString();
  if (id === "all") {
    db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL").run(at, actor.id);
    return "/citizen?view=tracking#notifications";
  }
  const owned = db.prepare(`SELECT n.report_id FROM notifications n JOIN reports r ON r.id = n.report_id
    WHERE n.id = ? AND ${visible}`).get(id, actor.id, actor.id);
  if (!owned) return null;
  db.prepare("UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?").run(at, id, actor.id);
  return `/citizen?view=tracking#report-${owned.report_id}`;
}
