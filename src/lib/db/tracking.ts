import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { LanguageCode, Status, WorkspaceRole } from "@/lib/domain";
import { activeStageSql, feedbackAllowed, legacyStages, legacyStatus, transitions, type FeedbackAction, type ResolutionSummary, type Stage, type Verification } from "@/lib/track/policy";
import { audit, directionForReports } from "./incidents";
import { digest } from "./intake";
import { notifyIncident, notifyReport } from "./notifications";
import { attachFeedbackPhoto, MissingPhoto } from "./phase3";
import type { Actor, Report } from "./repository";
import { database, transaction } from "./sqlite";
import { assignField, cancelField, incidentAssignments, reviewField } from "./field";

type Incident = {
  id: string; ticket: string; stage: Stage; verification: Verification; cycle: number;
  estimate: string | null; routeKind:string|null; routeOwner:string|null; assignment: string | null; deskAssigned: number; jurisdiction: number; hasTeam: number;
};
type ReportMember = Incident & { reportId: string };
export type HistoryEntry = { id: number; at: string; stage: Stage; role: WorkspaceRole | null };
export type Feedback = {
  id: string; incidentId: string; reportId: string; citizen: string; cycle: number; action: FeedbackAction; body: string; language: LanguageCode;
  at: string; outcome: "reopened" | "declined" | null; reviewReason: string | null; reviewedAt: string | null;
  photoId: string | null; photoFindings: string | null;
};
type Change = "updated" | "missing" | "transition" | "changed" | "invalid";

const incidentColumns = `i.id, i.public_ticket AS ticket, ${activeStageSql} AS stage, i.verification, i.resolution_cycle AS cycle,
  i.estimated_resolution AS estimate, i.authority_mapping_id AS assignment,
  (SELECT kind FROM jurisdiction_decisions WHERE incident_id=i.id ORDER BY event_id DESC LIMIT 1) AS routeKind,
  (SELECT owner FROM jurisdiction_decisions WHERE incident_id=i.id ORDER BY event_id DESC LIMIT 1) AS routeOwner,
  (i.authority_mapping_id IS NOT NULL OR EXISTS (SELECT 1 FROM incident_work w WHERE w.incident_id=i.id AND w.jurisdiction_confirmed=1)) AS jurisdiction,
  EXISTS (SELECT 1 FROM incident_work w WHERE w.incident_id=i.id AND w.assigned_team='resolution') AS hasTeam,
  EXISTS (SELECT 1 FROM incident_events AS assigned_event WHERE assigned_event.incident_id = i.id
    AND assigned_event.kind = 'lifecycle' AND assigned_event.value = 'assigned') AS deskAssigned`;

export function incidentForOfficer(actor: Actor, id: string, db = database()) {
  if (actor.role !== "officer") return null;
  return db.prepare(`SELECT ${incidentColumns} FROM incidents i WHERE i.id = ? AND EXISTS (SELECT 1 FROM reports WHERE incident_id = i.id)`)
    .get(id) as Incident | undefined;
}

export function reportForCitizen(actor: Actor, report: string, db = database()) {
  if (actor.role !== "citizen") return null;
  return db.prepare(`SELECT ${incidentColumns}, r.id AS reportId FROM reports r JOIN incidents i ON r.incident_id = i.id
    JOIN subscriptions s ON s.user_id = r.reporter_id AND s.incident_id = i.id WHERE r.id = ? AND r.reporter_id = ?`)
    .get(report, actor.id) as ReportMember | undefined;
}

export function citizenClosure(actor: Actor, report: string, bytes = false) {
  const db = database();
  const owned = reportForCitizen(actor,report,db);
  if (owned?.stage !== "closed") return null;
  return db.prepare(`SELECT c.public_note AS note, p.source, m.created_at AS submitted, v.reviewed_at AS approved,
    ${bytes ? "p.bytes" : "NULL"} AS bytes FROM citizen_closures c
    JOIN field_reviews v ON v.assignment_id = c.assignment_id JOIN field_reports r ON r.assignment_id = c.assignment_id
    JOIN messages m ON m.id = r.message_id LEFT JOIN field_photos p ON p.id = r.photo_id AND c.photo_shared = 1 AND r.share_photo = 1
    WHERE c.incident_id = ? AND r.outcome = 'completed'`).get(owned.id) as
    { note:string; source:"camera"|"evaluation"|null; submitted:string; approved:string; bytes:Uint8Array<ArrayBuffer>|null } | undefined;
}

export function updatePreference(actor: Actor, language: LanguageCode, db = database()) {
  if (actor.role === "citizen") db.prepare("UPDATE users SET preferred_language = ? WHERE id = ? AND role = 'citizen'").run(language, actor.id);
}

const feedbackColumns = `f.id, f.incident_id AS incidentId, f.report_id AS reportId, f.citizen_id AS citizen, f.cycle, f.action, f.body, f.language,
  f.created_at AS at, d.outcome, d.reason AS reviewReason, d.created_at AS reviewedAt, p.id AS photoId, p.findings AS photoFindings`;
const feedbackJoins = `LEFT JOIN feedback_reviews d ON d.feedback_id = f.id LEFT JOIN staged_and_submitted_photos p ON p.feedback_id = f.id`;

function latestFeedback(db: DatabaseSync, incident: Incident) {
  const latest = db.prepare(`SELECT ${feedbackColumns}
    FROM subscriptions s JOIN resolution_feedback f ON f.sequence = (
      SELECT max(sequence) FROM resolution_feedback WHERE incident_id = s.incident_id AND citizen_id = s.user_id AND cycle = ?
    ) ${feedbackJoins} WHERE s.incident_id = ?`).all(incident.cycle, incident.id) as Feedback[];
  const citizens = Number(db.prepare("SELECT count(*) AS n FROM subscriptions WHERE incident_id = ?").get(incident.id)?.n ?? 0);
  const confirmed = latest.filter((item) => item.action === "confirm").length;
  const pending = latest.filter((item) => item.action !== "confirm" && item.outcome === null);
  const data: ResolutionSummary = { citizens, confirmed, outstanding: citizens - latest.length,
    disputed: latest.length - confirmed, pending: pending.length };
  return { data, pending };
}

export function officerResolution(actor: Actor, id: string) {
  const db = database();
  const incident = incidentForOfficer(actor, id, db);
  if (!incident) return null;
  const feedback = db.prepare(`SELECT ${feedbackColumns} FROM resolution_feedback f ${feedbackJoins}
    WHERE f.incident_id = ? ORDER BY f.sequence DESC`).all(id) as Feedback[];
  const { data, pending } = latestFeedback(db, incident);
  return { summary: data, feedback, pending: new Set(pending.map((item) => item.id)) };
}

export function trackingForCitizen(actor: Actor, report: string) {
  const db = database();
  const owned = reportForCitizen(actor, report, db);
  if (!owned) return null;
  const { data } = latestFeedback(db, owned);
  const feedback = db.prepare(`SELECT ${feedbackColumns}
    FROM resolution_feedback f ${feedbackJoins}
    WHERE f.report_id = ? AND f.citizen_id = ? ORDER BY f.sequence ASC`).all(report, actor.id) as Feedback[];
  const entries = db.prepare(`SELECT e.id, e.occurred_at AS at, e.kind, e.value, COALESCE(f.team,u.role) AS role
    FROM incident_events e LEFT JOIN users u ON u.id = e.actor_id LEFT JOIN field_actors f ON f.user_id = e.actor_id
    WHERE e.incident_id = ? AND e.kind IN ('status','lifecycle') ORDER BY e.occurred_at ASC, e.id ASC`)
    .all(owned.id) as { id: number; at: string; kind: string; value: Stage | Status | "awaiting_confirmation"; role: WorkspaceRole | null }[];
  const history: HistoryEntry[] = entries.map(({ id, at, kind, value, role }) =>
    ({ id, at, role, stage: kind === "status" ? legacyStages[value as Status] : value === "awaiting_confirmation" ? "work_completed" : value as Stage }));
  const fieldHistory = db.prepare(`SELECT id, occurred_at AS at, kind, value FROM incident_events
    WHERE incident_id=? AND ((value='field_verification' AND kind IN ('team_assignment','team_submit'))
      OR (kind='team_report_reviewed' AND value IN ('confirmed','not_found','inconclusive'))
      OR (kind='team_progress' AND value='resolution')) ORDER BY id`).all(owned.id) as {id:number;at:string;kind:string;value:string}[];

  const routable = db.prepare(`SELECT i.category AS incidentCategory, r.created_at AS createdAt,
    COALESCE(l.city, i.city) AS city, l.state, l.district, l.locality, l.address, l.lat, l.lon,
    r.transcript,
    l.gps_result AS gpsResult, l.explanation AS gpsExplanation, l.proof AS locationProof, r.needs_clarification AS needsClarification,
    l.report_id IS NOT NULL AS phase3, p.findings AS photoFindings, request.report_id IS NOT NULL AS requested
    FROM reports r JOIN incidents i ON i.id = r.incident_id LEFT JOIN report_places l ON l.report_id = r.id
    LEFT JOIN staged_and_submitted_photos p ON p.report_id = r.id
    LEFT JOIN report_route_requests request ON request.report_id = r.id WHERE i.id = ?`)
    .all(owned.id) as (RoutableReport & { requested: number })[];
  const proposed = !owned.assignment && routable.length ? directionForReports(routable, routable.some((row) => row.requested)).proposed : null;

  return { ...owned, proposed, summary: data, history, fieldHistory, feedback };
}

export function changeStage(actor: Actor, id: string, next: Stage, expected: Stage, reason: string,
  publication = {sharePhoto:false,note:""}): Change {
  const db = database();
  return transaction(db, () => {
    const incident = incidentForOfficer(actor, id, db);
    if (!incident) return "missing";
    if (incident.stage !== expected) return "changed";
    if (next === "in_progress" || next === "work_completed") return "transition";
    const assignments = incidentAssignments(id,db);
    const completed = assignments.find((item) => item.team === "resolution" && item.status !== "cancelled");
    if (next === "closed" && (completed?.outcome !== "completed" || !completed.photo || completed.reviewedAt)) return "transition";
    if (next === "closed" && publication.sharePhoto && !completed?.sharePhoto) return "invalid";
    if (!transitions(incident.stage, incident.verification, { jurisdiction: Boolean(incident.jurisdiction), team: Boolean(incident.hasTeam) }).includes(next)) return "transition";
    const now = new Date().toISOString();
    db.prepare("UPDATE incidents SET operational_status=?, status=?, updated_at=? WHERE id=?")
      .run(next, legacyStatus(next), now, id);
    if (next === "assigned") {
      if (!assignField(db,actor,id,"resolution",reason,now)) throw new Error("Active resolution assignment.");
      db.prepare(`INSERT INTO incident_work(incident_id,assigned_team,updated_at) VALUES (?,'resolution',?)
        ON CONFLICT(incident_id) DO UPDATE SET assigned_team='resolution', updated_at=excluded.updated_at`).run(id, now);
    }
    if (next === "under_verification" && ["assigned","in_progress","work_completed"].includes(expected)) {
      cancelField(db,actor,id,"resolution",reason,now);
      db.prepare("UPDATE incident_work SET completed_at=NULL, assigned_team=NULL WHERE incident_id=?").run(id);
    }
    if (next === "closed" && completed) {
      reviewField(db,completed,actor,reason,now);
      db.prepare("INSERT INTO citizen_closures VALUES (?,?,?,?)").run(id,completed.id,Number(publication.sharePhoto),publication.note);
      if (publication.sharePhoto) audit(db,id,now,"completion_photo_shared",null,{actor:actor.id});
    }
    const event = audit(db, id, now, "lifecycle", next, { actor: actor.id, reason });
    notifyIncident(db, id, `event:${event}`, next === "closed" ? "resolution" : "status", next, now);
    return "updated";
  });
}

export function reviewVerification(actor: Actor, id: string, verification: Verification, reason: string): Change {
  const db = database();
  return transaction(db, () => {
    const incident = incidentForOfficer(actor, id, db);
    if (!incident) return "missing";
    if (!["received","under_verification","reopened"].includes(incident.stage) || !reason) return "transition";
    if (verification === "reviewed" && !db.prepare(`SELECT 1 FROM incident_work WHERE incident_id=?
      AND verification_method IN ('field','remote')`).get(id)) return "transition";
    const now = new Date().toISOString();
    db.prepare("UPDATE incidents SET verification = ?, updated_at = ? WHERE id = ?").run(verification, now, id);
    audit(db, id, now, "verification", verification, { actor: actor.id, reason });
    return "updated";
  });
}

export function setEstimate(actor: Actor, id: string, value: string | null, reason: string): Change {
  const db = database();
  return transaction(db, () => {
    const incident = incidentForOfficer(actor, id, db);
    if (!incident) return "missing";
    if (incident.stage === "closed") return "transition";
    if (incident.estimate === value) return "updated";
    const now = new Date().toISOString();
    db.prepare("UPDATE incidents SET estimated_resolution = ?, updated_at = ? WHERE id = ?").run(value, now, id);
    audit(db, id, now, "estimate", value, { actor: actor.id, reason });
    return "updated";
  });
}

export function declineReopening(actor: Actor, incidentId: string, feedbackId: string, reason: string): Change {
  const db = database();
  return transaction(db, () => {
    const incident = incidentForOfficer(actor, incidentId, db);
    if (!incident) return "missing";
    if (incident.stage !== "closed") return "transition";
    const item = latestFeedback(db, incident).pending.find((feedback) => feedback.id === feedbackId);
    if (!item) return "changed";
    const now = new Date().toISOString();
    db.prepare("INSERT INTO feedback_reviews VALUES (?, ?, 'declined', ?, ?)").run(item.id, actor.id, reason, now);
    const event = audit(db, incidentId, now, "reopen_declined", null, { report: item.reportId, actor: actor.id, reason });
    notifyReport(db, item.reportId, `event:${event}`, "declined", null, now);
    return "updated";
  });
}

export type FeedbackInput = { incident: string; action: FeedbackAction; body: string; language: LanguageCode; cycle: number; nonce: string; photoId: string | null };
export function sendFeedback(actor: Actor, reportId: string, input: FeedbackInput): Change {
  if (actor.role !== "citizen") return "missing";
  const db = database();
  return transaction(db, () => {
    const owned = reportForCitizen(actor, reportId, db);
    if (!owned) return "missing";
    const fingerprint = digest(JSON.stringify([reportId, input.incident, input.cycle, input.action, input.body, input.language, input.photoId]));
    const prior = db.prepare("SELECT fingerprint FROM resolution_feedback WHERE citizen_id = ? AND nonce = ?").get(actor.id, input.nonce);
    if (prior) return prior.fingerprint === fingerprint ? "updated" : "changed";
    if (owned.id !== input.incident || owned.cycle !== input.cycle) return "changed";
    if (!feedbackAllowed()) return "transition";
    const recent = db.prepare(`SELECT f.id, f.action, f.body FROM resolution_feedback f LEFT JOIN feedback_reviews d ON d.feedback_id = f.id
      WHERE f.incident_id = ? AND f.citizen_id = ? AND f.cycle = ? ORDER BY f.sequence DESC LIMIT 1`).get(owned.id, actor.id, input.cycle);
    if (recent && recent.action === input.action && recent.body === input.body && !input.photoId &&
      !db.prepare("SELECT 1 FROM feedback_reviews WHERE feedback_id = ?").get(recent.id)) return "updated";

    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO resolution_feedback(id, incident_id, report_id, citizen_id, cycle, action, language, body, created_at, nonce, fingerprint)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, owned.id, reportId, actor.id, input.cycle, input.action,
        input.language, input.body, now, input.nonce, fingerprint);
    if (input.photoId) {
      if (input.action === "confirm") throw new MissingPhoto();
      attachFeedbackPhoto(db, actor, id, reportId, input.photoId, input.body);
      if (owned.stage !== "closed") {
        db.prepare("UPDATE incidents SET verification = 'follow_up' WHERE id = ?").run(owned.id);
        audit(db, owned.id, now, "verification", "follow_up", { report: reportId, actor: actor.id, reason: "Supplemental evidence submitted for review." });
      }
    }
    audit(db, owned.id, now, "resolution_feedback", input.action, { report: reportId, actor: actor.id });
    return "updated";
  });
}

export type TrackingData = NonNullable<ReturnType<typeof trackingForCitizen>>;
export type OfficerResolution = NonNullable<ReturnType<typeof officerResolution>>;
export type RoutableReport = Pick<Report, "city" | "district" | "state" | "locality" | "address" | "lat" | "lon" | "gpsResult" |
  "gpsExplanation" | "locationProof" | "phase3" | "photoFindings" | "needsClarification" | "createdAt" | "incidentCategory" | "transcript">;
