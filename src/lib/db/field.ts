import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { FieldTeam, LanguageCode } from "@/lib/domain";
import { legacyStatus, type Stage } from "@/lib/track/policy";
import { audit } from "./incidents";
import { notifyIncident } from "./notifications";
import type { Actor, FieldActor } from "./repository";
import { database, transaction } from "./sqlite";

const active = "'assigned','accepted','in_progress'";
const photoTtl = 2 * 60 * 60 * 1000;
export const inspectionOutcomes = ["confirmed", "not_found", "inconclusive"] as const;
type Outcome = typeof inspectionOutcomes[number] | "completed";
type AssignmentStatus = "assigned" | "accepted" | "in_progress" | "submitted" | "cancelled";

type Assignment = {
  id: string; incident: string; team: FieldTeam; status: AssignmentStatus; assignedAt: string; instructions: string;
  acceptedBy: string | null; acceptedAt: string | null; startedAt: string | null;
  outcome: Outcome | null; body: string | null; language: LanguageCode | null; reportedAt: string | null;
  photo: string | null; source: "camera" | "evaluation" | null; reviewedAt: string | null; reviewReason: string | null;
  photoRequired: number; sharePhoto: number;
};
const columns = `a.id, a.incident_id AS incident, a.team, a.status, a.assigned_at AS assignedAt, a.instructions,
  a.accepted_by AS acceptedBy, a.accepted_at AS acceptedAt, a.started_at AS startedAt,
  r.outcome, m.body, m.language, m.created_at AS reportedAt, p.id AS photo, p.source, v.reviewed_at AS reviewedAt, v.reason AS reviewReason,
  a.photo_required AS photoRequired, COALESCE(r.share_photo,0) AS sharePhoto`;
const joins = `LEFT JOIN field_reports r ON r.assignment_id = a.id LEFT JOIN messages m ON m.id = r.message_id
  LEFT JOIN field_photos p ON p.id = r.photo_id LEFT JOIN field_reviews v ON v.assignment_id = r.assignment_id`;

export function incidentAssignments(incident: string, db = database()) {
  return db.prepare(`SELECT ${columns} FROM field_assignments a ${joins}
    WHERE a.incident_id = ? ORDER BY a.assigned_at DESC, a.rowid DESC`).all(incident) as Assignment[];
}

export function fieldQueue(actor: FieldActor) {
  return database().prepare(`SELECT ${columns}, i.public_ticket AS ticket, i.city, i.category, i.operational_status AS stage
    FROM field_assignments a ${joins} JOIN incidents i ON i.id = a.incident_id
    WHERE a.team = ? AND (a.accepted_by = ? OR a.status = 'assigned')
    ORDER BY a.status IN ('submitted','cancelled'), a.assigned_at DESC LIMIT 100`)
    .all(actor.team, actor.id) as (Assignment & { ticket: string; city: string; category: string | null; stage: string })[];
}

export function fieldAssignment(actor: FieldActor, id: string, db = database()) {
  return db.prepare(`SELECT ${columns} FROM field_assignments a ${joins} WHERE a.id = ?
    AND a.team = ? AND (a.accepted_by = ? OR a.status = 'assigned')`).get(id, actor.team, actor.id) as Assignment | undefined;
}

export function fieldDetails(actor: FieldActor, id: string) {
  const assignment = fieldAssignment(actor, id);
  if (!assignment || assignment.acceptedBy !== actor.id || assignment.status === "cancelled") return null;
  return database().prepare(`SELECT COALESCE(l.city, i.city) AS city, l.state, l.locality, l.address, l.lat, l.lon,
    r.transcript, r.english_translation AS english, p.id AS photo FROM reports r JOIN incidents i ON i.id = r.incident_id
    LEFT JOIN report_places l ON l.report_id = r.id LEFT JOIN staged_and_submitted_photos p ON p.report_id = r.id AND p.field_share = 1
    WHERE r.incident_id = ? ORDER BY r.created_at, r.id`).all(assignment.incident) as
    {city:string; state:string|null; locality:string|null; address:string|null; lat:number|null; lon:number|null;
      transcript:string; english:string|null; photo:string|null}[];
}

export function fieldUpdates(id: string) {
  return database().prepare(`SELECT m.body, m.language, m.created_at AS at FROM field_updates u
    JOIN messages m ON m.id = u.message_id WHERE u.assignment_id = ? ORDER BY m.created_at, m.rowid`)
    .all(id) as {body:string; language:LanguageCode; at:string}[];
}

export function reviewedCompletionMessage(incident: string) {
  const row = database().prepare(`SELECT r.message_id AS message FROM field_assignments a JOIN field_reports r ON r.assignment_id = a.id
    JOIN field_reviews v ON v.assignment_id = a.id WHERE a.incident_id = ? AND r.outcome = 'completed'
    ORDER BY v.reviewed_at DESC LIMIT 1`).get(incident);
  return row ? String(row.message) : null;
}

export function assignField(db: DatabaseSync, actor: Actor, incident: string, team: FieldTeam, reason: string, now: string, photoRequired = false) {
  if (db.prepare(`SELECT 1 FROM field_assignments WHERE incident_id=? AND team=? AND status IN (${active})`).get(incident, team)) return false;
  db.prepare("INSERT INTO field_assignments (id,incident_id,team,status,assigned_by,assigned_at,instructions,photo_required) VALUES (?,?,?,'assigned',?,?,?,?)")
    .run(randomUUID(),incident,team,actor.id,now,reason,Number(photoRequired));
  audit(db,incident,now,"team_assignment",team,{actor:actor.id,reason});
  return true;
}

export function cancelField(db: DatabaseSync, actor: Actor, incident: string, team: FieldTeam, reason: string, now: string) {
  if (db.prepare(`UPDATE field_assignments SET status='cancelled' WHERE incident_id=? AND team=? AND status IN (${active})`)
    .run(incident,team).changes) audit(db,incident,now,"team_cancelled",team,{actor:actor.id,reason});
}

export function reviewField(db: DatabaseSync, assignment: Assignment, officer: Actor, reason: string, now: string) {
  db.prepare("INSERT INTO field_reviews VALUES (?,?,?,?)").run(assignment.id,officer.id,now,reason);
  audit(db,assignment.incident,now,"team_report_reviewed",assignment.outcome,{actor:officer.id,reason});
}

function publish(db: DatabaseSync, actor: FieldActor, row: Assignment, body: string, language: LanguageCode, consent: boolean, now: string) {
  const id = randomUUID();
  db.prepare(`INSERT INTO messages(id,incident_id,author_id,language,body,created_at,processing_consent)
    VALUES (?,?,?,?,?,?,?)`).run(id,row.incident,actor.id,language,body,now,Number(consent));
  notifyIncident(db,row.incident,`message:${id}`,"shared_reply",null,now);
  return id;
}

function lifecycle(db: DatabaseSync, actor: FieldActor, row: Assignment, stage: Stage, now: string) {
  db.prepare("UPDATE incidents SET operational_status='in_progress', status=?, updated_at=? WHERE id=?")
    .run(legacyStatus(stage),now,row.incident);
  const event = audit(db,row.incident,now,"lifecycle",stage,{actor:actor.id});
  notifyIncident(db,row.incident,`event:${event}`,"status",stage,now);
}

export type FieldInput = {action:"accept"|"start"|"progress"|"submit"; body:string; language:LanguageCode; consent:boolean; outcome:Outcome|null;
  photo:string|null; nonce:string|null; sharePhoto:boolean};

export function updateField(actor: FieldActor, id: string, input: FieldInput) {
  const db = database();
  return transaction(db, () => {
    const row = fieldAssignment(actor,id,db);
    if (!row) return "missing";
    const now = new Date().toISOString();
    if (input.action === "accept" && row.status === "assigned") {
      db.prepare("UPDATE field_assignments SET status='accepted', accepted_by=?, accepted_at=? WHERE id=?").run(actor.id,now,id);
    } else if (input.action === "start" && row.status === "accepted") {
      db.prepare("UPDATE field_assignments SET status='in_progress', started_at=? WHERE id=?").run(now,id);
      if (row.team === "resolution") lifecycle(db,actor,row,"in_progress",now);
    } else if (row.status === "in_progress" && input.action === "progress" && row.team === "resolution" && input.body) {
      const prior = db.prepare(`SELECT m.body, m.language, m.processing_consent FROM field_updates u
        JOIN messages m ON m.id=u.message_id WHERE u.assignment_id=? AND u.nonce=?`).get(id,input.nonce);
      if (prior) return prior.body === input.body && prior.language === input.language && prior.processing_consent === Number(input.consent) ? "updated" : "transition";
      const message = publish(db,actor,row,input.body,input.language,input.consent,now);
      db.prepare("INSERT INTO field_updates(message_id,assignment_id,nonce) VALUES (?,?,?)").run(message,id,input.nonce);
    } else if (row.status === "in_progress" && input.action === "submit" && input.body) {
      const outcome = input.outcome;
      if (!outcome || (row.team === "resolution") !== (outcome === "completed")) return "outcome";
      if ((outcome === "completed" || outcome === "confirmed" && row.photoRequired) && !input.photo) return "photo";
      if (input.photo && !db.prepare("SELECT 1 FROM field_photos WHERE id=? AND assignment_id=? AND actor_id=? AND expires_at>?")
        .get(input.photo,id,actor.id,now)) return "photo";
      const message = row.team === "resolution"
        ? publish(db,actor,row,input.body,input.language,input.consent,now)
        : randomUUID();
      if (row.team === "field_verification") {
        // Inspection findings stay with the authorized team and reviewing officers.
        db.prepare(`INSERT INTO messages(id,incident_id,author_id,language,body,created_at,processing_consent)
          VALUES (?,?,?,?,?,?,?)`).run(message,row.incident,actor.id,input.language,input.body,now,Number(input.consent));
      }
      db.prepare("INSERT INTO field_reports(assignment_id,message_id,outcome,photo_id,share_photo) VALUES (?,?,?,?,?)")
        .run(id,message,outcome,input.photo,Number(outcome === "completed" && Boolean(input.photo) && input.sharePhoto));
      db.prepare("UPDATE field_assignments SET status='submitted' WHERE id=?").run(id);
      if (outcome === "completed") {
        db.prepare("UPDATE incident_work SET completed_at=?, updated_at=? WHERE incident_id=?").run(now,now,row.incident);
        lifecycle(db,actor,row,"work_completed",now);
      }
    } else return "transition";
    audit(db,row.incident,now,"team_" + input.action,row.team,{actor:actor.id,reason:input.action === "submit" ? input.outcome ?? "" : ""});
    return "updated";
  });
}

export function storeFieldPhoto(actor: FieldActor, id: string, bytes: Buffer, source: "camera"|"evaluation") {
  const db = database();
  return transaction(db,()=> {
    if (fieldAssignment(actor,id,db)?.status !== "in_progress") return null;
    const now = new Date().toISOString();
    db.prepare(`DELETE FROM field_photos WHERE expires_at<=? AND id NOT IN
      (SELECT photo_id FROM field_reports WHERE photo_id IS NOT NULL)`).run(now);
    const used = Number(db.prepare("SELECT COALESCE(sum(length(bytes)),0) AS size FROM field_photos").get()?.size);
    if (used + bytes.length > 72 * 1024 * 1024) return null;
    const photo = randomUUID();
    db.prepare("INSERT INTO field_photos VALUES (?,?,?,?,?,?,?)")
      .run(photo,id,actor.id,bytes,source,now,new Date(Date.now()+photoTtl).toISOString());
    return photo;
  });
}

export function fieldPhoto(id: string, officer: Actor | undefined, team: FieldActor | undefined) {
  if (!officer && !team) return;
  const db = database();
  const photo = db.prepare(`SELECT p.bytes FROM field_photos p JOIN field_assignments a ON a.id = p.assignment_id
    WHERE p.id = ? AND ((? = 'officer' AND EXISTS (SELECT 1 FROM field_reports r WHERE r.photo_id = p.id))
    OR (a.team = ? AND a.accepted_by = ? AND a.status != 'cancelled' AND
      (p.expires_at > ? OR EXISTS (SELECT 1 FROM field_reports r WHERE r.photo_id = p.id))))`)
    .get(id,officer?.role ?? null,team?.team ?? null,team?.id ?? null,new Date().toISOString());
  return photo?.bytes as Uint8Array<ArrayBuffer> | undefined;
}

export function fieldCitizenPhoto(actor: FieldActor, assignment: string, photo: string) {
  const db = database();
  const row = fieldAssignment(actor,assignment,db);
  if (!row || row.acceptedBy !== actor.id || row.status === "cancelled") return;
  return db.prepare(`SELECT p.bytes FROM staged_and_submitted_photos p JOIN reports r ON r.id = p.report_id
    WHERE p.id = ? AND r.incident_id = ? AND p.field_share = 1`).get(photo,row.incident)?.bytes as Uint8Array<ArrayBuffer> | undefined;
}
