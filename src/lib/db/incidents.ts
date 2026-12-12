import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Category, Role, Status } from "@/lib/domain";
import type { GpsResult, LocationRecord } from "@/lib/location/model";
import { authorities } from "@/lib/routing/catalogue";
import { evidenceFlags, proposeRoute, type LocationProof, type RouteFlag } from "@/lib/routing/route";
import type { Findings } from "@/lib/verify/model";
import { notifyIncident, notifyReport } from "./notifications";
import type { RoutableReport } from "./tracking";
import type { Actor } from "./repository";
import { database, transaction } from "./sqlite";

export function audit(db: DatabaseSync, incident: string, now: string, kind: string, value: string | null = null,
  details: { report?: string; actor?: string; reason?: string } = {}) {
  return db.prepare(`INSERT INTO incident_events (incident_id, occurred_at, kind, value, report_id, actor_id, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(incident, now, kind, value, details.report ?? null, details.actor ?? null, details.reason ?? "").lastInsertRowid;
}

export function openIncident(db: DatabaseSync, city: string, category: Category | null, now: string, reportedAt = now, actor?: string) {
  const id = randomUUID();
  const prefix = id.slice(0, 8).toUpperCase();
  const ticket = db.prepare("SELECT 1 FROM incidents WHERE public_ticket = ?").get(`VS-${prefix}`) ? id.toUpperCase() : prefix;
  db.prepare(`INSERT INTO incidents (id, public_ticket, city, category, status, routing_status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'received', 'manual_review', ?, ?)`).run(id, `VS-${ticket}`, city, category, reportedAt, now);
  audit(db, id, now, "lifecycle", "received", { actor });
  return id;
}

type Event = { id: number; incidentId: string; reportId: string | null; at: string; kind: string; value: string | null; reason: string; role: Role | "field_verification" | "resolution" | null };
export type Link = {
  reportId: string; targetId: string; targetTicket: string; originTicket: string | null;
  state: "pending" | "linked" | "confirmed" | "rejected" | "separated";
};
export type AuthorityRequestRecord = { reportId: string; choice: string; reason: string };
type IncidentInfo = {
  id: string; category: Category | null; public_ticket: string; status: Status; assignment: string | null;
};

export function officerDetails(actor: Actor, incident: string) {
  if (actor.role !== "officer") throw new Error("Officer role required.");
  const db = database();
  return {
    events: db.prepare(`SELECT e.id, e.incident_id AS incidentId, e.report_id AS reportId, e.occurred_at AS at, e.kind, e.value, e.reason, COALESCE(f.team,u.role) AS role
      FROM incident_events e LEFT JOIN users u ON u.id = e.actor_id LEFT JOIN field_actors f ON f.user_id = u.id
      WHERE e.incident_id = ? ORDER BY e.id DESC`).all(incident) as Event[],
    links: db.prepare(`SELECT l.report_id AS reportId, l.target_id AS targetId, t.public_ticket AS targetTicket,
      o.public_ticket AS originTicket, l.state FROM report_links l JOIN incidents t ON t.id = l.target_id
      LEFT JOIN incidents o ON o.id = l.origin_id WHERE l.report_id IN (SELECT id FROM reports WHERE incident_id = ?)`).all(incident) as Link[],
    requests: db.prepare(`SELECT report_id AS reportId, choice, reason FROM report_route_requests
      WHERE report_id IN (SELECT id FROM reports WHERE incident_id = ?)`).all(incident) as AuthorityRequestRecord[],
  };
}

const manualGps: GpsResult = { status: "manual", distance: null, accuracy: null };

export function directionForReports(reports: RoutableReport[], requested: boolean) {
  const first = reports.reduce((oldest, report) => report.createdAt < oldest.createdAt ? report : oldest);
  const place: LocationRecord = {
    city: first.city, state: first.state ?? "", district: first.district ?? "", locality: first.locality ?? "", address: first.address ?? "",
    pin: first.lat === null || first.lon === null ? null : { lat: first.lat, lon: first.lon },
    gps: first.gpsResult ? JSON.parse(first.gpsResult) as GpsResult : manualGps, explanation: first.gpsExplanation ?? "",
  };
  const flags = new Set<RouteFlag>(requested ? ["citizen"] : []);
  for (const report of reports) {
    const findings = report.photoFindings ? JSON.parse(report.photoFindings) as Findings : null;
    for (const flag of evidenceFlags(findings, Boolean(report.phase3))) flags.add(flag);
    const gps = report.gpsResult ? JSON.parse(report.gpsResult) as GpsResult : manualGps;
    if (gps.status === "mismatch" || gps.status === "inaccurate") flags.add("gps");
    if (report.needsClarification) flags.add("clarify");
    if (!report.locationProof) flags.add("address");
  }
  return proposeRoute(place, first.incidentCategory, first.locationProof ? JSON.parse(first.locationProof) as LocationProof : null,
    [...flags], first.transcript);
}

export function jurisdictionDecision(id: string) {
  return database().prepare(`SELECT j.kind, j.owner, j.source_url AS source, e.reason, e.occurred_at AS at FROM jurisdiction_decisions j
    JOIN incident_events e ON e.id = j.event_id WHERE j.incident_id = ? ORDER BY j.event_id DESC LIMIT 1`).get(id) as
    { kind:string; owner:string|null; source:string|null; reason:string; at:string } | undefined;
}

export function assignIncident(officer: Actor, id: string, choice: string, reason: string, owner = "", source = "") {
  if (officer.role !== "officer") throw new Error("Officer role required.");
  const db = database();
  const authority = authorities.find((row) => row.id === choice);
  return transaction(db, () => {
    const target = db.prepare(`SELECT i.public_ticket AS ticket, i.category, i.authority_mapping_id AS previous, i.city,
      l.state, i.operational_status AS stage FROM incidents i LEFT JOIN incident_locations l ON l.incident_id = i.id
      WHERE i.id = ? AND EXISTS (SELECT 1 FROM reports WHERE incident_id = i.id)`).get(id);
    if (!target) return "missing";
    if (target.stage === "closed") return "closed";
    if (target.stage === "assigned" || target.stage === "in_progress") return "routingLocked";
    const researched = choice === "institution" || choice === "government";
    const simulation = choice === "simulation";
    if (researched) {
      const url = URL.canParse(source) ? new URL(source) : null;
      if (!url || url.protocol !== "https:" || !url.hostname.includes(".") || url.username || url.password || source.length > 850
        || owner.length < 3 || owner.length > 160 || reason.length < 12) return "routingSource";
    }
    if (simulation && reason.length < 12) return "routingSource";
    if (choice !== "manual" && !researched && !simulation) {
      if (!authority || authority.category !== target.category) return "invalid";
      const location = {
        city: String(target.city), state: String(target.state ?? ""), district: "", locality: "", address: "",
        pin: null, gps: manualGps, explanation: "",
      };
      if (!proposeRoute(location, authority.category, null, []).options.includes(choice)) return "invalid";
    }
    const now = new Date().toISOString();
    db.prepare("UPDATE incidents SET routing_status = ?, authority_mapping_id = ?, updated_at = ? WHERE id = ?")
      .run(authority ? "mapped" : "manual_review", authority?.id ?? null, now, id);
    db.prepare(`INSERT INTO incident_work (incident_id,updated_at,jurisdiction_confirmed) VALUES (?,?,?)
      ON CONFLICT(incident_id) DO UPDATE SET jurisdiction_confirmed=excluded.jurisdiction_confirmed, updated_at=excluded.updated_at`)
      .run(id,now,Number(researched || simulation));
    const prior = authorities.find((entry) => entry.id === target.previous)?.name ?? (target.previous ? String(target.previous) : "Manual review");
    const name = authority?.name ?? (researched ? owner : simulation ? "VaaniSetu demo repair desk" : null);
    const event = audit(db, id, now, "routing", simulation ? "Simulation only · " + name : name ?? "Manual review",
      { actor: officer.id, reason: `From ${prior}. ${reason}` });
    db.prepare("INSERT INTO jurisdiction_decisions VALUES (?,?,?,?,?)")
      .run(event,id,authority ? "catalogue" : choice,name,authority?.source ?? (researched ? source : null));
    notifyIncident(db, id, `event:${event}`, "assignment", authority?.id ?? (simulation ? "simulation" : null), now);
    return "updated";
  });
}

type LinkResult = "updated" | "missing" | "invalid" | "closed" | "alreadyLinked";
export function decideLink(officer: Actor, reportId: string, action: "confirm" | "reject" | "separate", reason: string): LinkResult {
  if (officer.role !== "officer") throw new Error("Officer role required.");
  const db = database();
  return transaction(db, () => {
    const row = db.prepare(`SELECT r.incident_id AS current, r.reporter_id AS owner, r.report_category AS category,
      r.created_at AS created, l.target_id AS target, l.origin_id AS origin, l.state
      FROM report_links l JOIN reports r ON r.id = l.report_id WHERE r.id = ?`).get(reportId) as {
        current: string; owner: string; category: Category | null; created: string; target: string; origin: string | null; state: Link["state"];
      } | undefined;
    if (!row) return "missing";
    const readIncident = db.prepare("SELECT *, authority_mapping_id AS assignment FROM incidents WHERE id = ?");
    const current = readIncident.get(row.current) as IncidentInfo;
    const target = readIncident.get(row.target) as IncidentInfo;
    const now = new Date().toISOString();
    const detail = { actor: officer.id, report: reportId, reason };
    let nextState: Link["state"];
    let destination = row.current;
    let origin = row.origin;
    if (action === "confirm") {
      if (row.state !== "pending" && row.state !== "linked") return "invalid";
      if (row.state === "pending") {
        if (target.status === "resolved") return "closed";
        if (target.category !== current.category || !db.prepare("SELECT 1 FROM reports WHERE incident_id = ?").get(row.target)) return "invalid";
        if (db.prepare("SELECT 1 FROM reports WHERE incident_id = ? AND reporter_id = ?").get(row.target, row.owner)) return "alreadyLinked";
        destination = row.target;
        // Keep provisional tickets, status history and audit available for reversal.
        origin = row.current;
      }
      nextState = "confirmed";
    } else if (row.state === "pending" && action === "reject") {
      nextState = "rejected";
    } else if ((row.state === "linked" && (action === "reject" || action === "separate")) ||
      (row.state === "confirmed" && action === "separate")) {
      if (!origin) {
        const location = db.prepare("SELECT city FROM report_places WHERE report_id = ?").get(reportId);
        if (!location) return "invalid";
        origin = openIncident(db, String(location.city), row.category, now, row.created, officer.id);
        db.prepare(`INSERT INTO incident_locations SELECT ?, state, district, locality, address, lat, lon, gps_result, explanation
          FROM report_places WHERE report_id = ?`).run(origin, reportId);
      }
      if (db.prepare("SELECT 1 FROM reports WHERE incident_id = ? AND reporter_id = ?").get(origin, row.owner)) return "alreadyLinked";
      destination = origin;
      nextState = action === "reject" ? "rejected" : "separated";
    } else return "invalid";

    if (destination !== row.current) {
      db.prepare("UPDATE reports SET incident_id = ? WHERE id = ?").run(destination, reportId);
      db.prepare(`DELETE FROM subscriptions WHERE user_id = ? AND incident_id = ? AND NOT EXISTS (
        SELECT 1 FROM reports WHERE reporter_id = ? AND incident_id = ?
      )`).run(row.owner, row.current, row.owner, row.current);
      db.prepare("INSERT OR IGNORE INTO subscriptions VALUES (?, ?, ?)").run(row.owner, destination, now);
      db.prepare("UPDATE incidents SET updated_at = ? WHERE id IN (?, ?)").run(now, row.current, destination);
      db.prepare("UPDATE incidents SET verification = 'pending' WHERE id = ? AND operational_status <> 'closed'").run(destination);
    }
    db.prepare("UPDATE report_links SET state = ?, origin_id = ? WHERE report_id = ?").run(nextState, origin, reportId);
    const next = readIncident.get(destination) as IncidentInfo;
    const other = destination !== row.current ? destination : row.target;
    const event = audit(db, row.current, now, `link_${nextState}`, other === row.target ? target.public_ticket : next.public_ticket, detail);
    notifyReport(db, reportId, `event:${event}`, "link", nextState, now);
    if (other !== row.current) audit(db, other, now, `link_${nextState}`, current.public_ticket, detail);
    return "updated";
  });
}
