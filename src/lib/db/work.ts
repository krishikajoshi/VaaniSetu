import { database, transaction } from "./sqlite";
import { audit } from "./incidents";
import { notifyIncident } from "./notifications";
import type { Actor } from "./repository";
import { evidenceDecision } from "@/lib/verify/policy";
import type { Findings } from "@/lib/verify/model";
import type { Category } from "@/lib/domain";
import { randomUUID } from "node:crypto";
import { attachFeedbackPhoto } from "./phase3";
import { assignField, cancelField, incidentAssignments, reviewField } from "./field";

export const methods = ["remote","field","inspection","more_evidence","field_inconclusive","field_not_found"] as const;
export type VerificationMethod = (typeof methods)[number];
export type Work = { method: VerificationMethod | null; team: "field_verification" | "resolution" | null };

export function readWork(id: string): Work {
  return database().prepare("SELECT verification_method AS method, assigned_team AS team FROM incident_work WHERE incident_id = ?").get(id) as Work | undefined
    ?? {method:null, team:null};
}

export function pendingEvidence(actor: Actor, report: string) {
  if (actor.role !== "citizen") return null;
  return database().prepare(`SELECT e.id AS request, r.incident_id AS incident, r.transcript FROM reports r
    JOIN incidents i ON i.id = r.incident_id JOIN incident_work w ON w.incident_id = i.id
    JOIN incident_events e ON e.id = (SELECT MAX(id) FROM incident_events WHERE incident_id = i.id
      AND kind = 'verification_method' AND value = 'more_evidence')
    WHERE r.id = ? AND r.reporter_id = ? AND w.verification_method = 'more_evidence'
    AND i.operational_status IN ('received','under_verification','assigned','in_progress','reopened')
    AND NOT EXISTS (SELECT 1 FROM evidence_followups f JOIN staged_and_submitted_photos p ON p.followup_id = f.id
      WHERE f.request_id = e.id AND f.report_id = r.id)`).get(report, actor.id) as
    { request:number; incident:string; transcript:string } | undefined;
}

export function submitEvidence(actor: Actor, report: string, photo: string) {
  const db = database();
  return transaction(db, () => {
    const pending = pendingEvidence(actor, report);
    if (!pending) return false;
    const now = new Date().toISOString();
    const id = db.prepare(`INSERT INTO evidence_followups VALUES (?,?,?,?)
      ON CONFLICT(request_id,report_id) DO UPDATE SET created_at = excluded.created_at RETURNING id`)
      .get(randomUUID(), pending.request, report, now)?.id as string;
    attachFeedbackPhoto(db, actor, id, report, photo, pending.transcript, "followup");
    audit(db, pending.incident, now, "supplemental_evidence", null, { actor: actor.id, report });
    return true;
  });
}

export function supplementalEvidence(incident: string) {
  return database().prepare(`SELECT p.id, p.findings FROM evidence_followups f
    JOIN reports r ON r.id = f.report_id JOIN staged_and_submitted_photos p ON p.followup_id = f.id
    WHERE r.incident_id = ? ORDER BY f.created_at DESC`).all(incident) as { id:string; findings:string }[];
}

export function decideWork(actor: Actor, id: string, method: VerificationMethod, reason: string, photoRequired = false) {
  if (actor.role !== "officer") return "missing";
  const db = database();
  return transaction(db, () => {
    const incident = db.prepare("SELECT operational_status AS stage, verification FROM incidents WHERE id = ? AND EXISTS (SELECT 1 FROM reports WHERE incident_id = ?)").get(id,id);
    if (!incident) return "missing";
    if (!["received","under_verification","reopened"].includes(String(incident.stage))) return "transition";
    const previous = readWork(id);
    if (incident.verification === "reviewed") return "transition";
    const inputs = db.prepare(`SELECT r.transcript, r.english_translation AS english, r.report_category AS category, p.findings
      FROM reports r LEFT JOIN staged_and_submitted_photos p ON p.report_id = r.id WHERE r.incident_id = ?`).all(id);
    if (method === "remote" && !inputs.every((row) => evidenceDecision(row.category as Category | null,
      row.findings ? JSON.parse(String(row.findings)) as Findings : null, `${row.transcript} ${row.english ?? ""}`).eligible)) return "transition";
    const inspection = incidentAssignments(id,db).find((item) => item.team === "field_verification" && item.status !== "cancelled");
    const outcome = {field:"confirmed",field_inconclusive:"inconclusive",field_not_found:"not_found"} as const;
    const expected = method === "field" || method === "field_inconclusive" || method === "field_not_found" ? outcome[method] : null;
    if (expected && (reason.length < 12 || previous.method !== "inspection" || inspection?.outcome !== expected || inspection.reviewedAt)) return "transition";
    if (previous.method === "inspection" && inspection?.status === "submitted" && !inspection.reviewedAt && !expected) return "transition";
    const now = new Date().toISOString();
    if (method === "inspection" && !assignField(db,actor,id,"field_verification",reason,now,photoRequired)) return "transition";
    if (method !== "inspection") cancelField(db,actor,id,"field_verification",reason,now);
    if (expected && inspection) reviewField(db,inspection,actor,reason,now);
    const stored = method === "field_inconclusive" || method === "field_not_found" ? "more_evidence" : method;
    const reviewed = method === "remote" || method === "field";
    const team = method === "inspection" ? "field_verification" : null;
    db.prepare(`INSERT INTO incident_work (incident_id,verification_method,assigned_team,updated_at) VALUES (?,?,?,?) ON CONFLICT(incident_id)
      DO UPDATE SET verification_method=excluded.verification_method, assigned_team=excluded.assigned_team, updated_at=excluded.updated_at`)
      .run(id,stored,team,now);
    db.prepare("UPDATE incidents SET verification = ?, updated_at = ? WHERE id = ?").run(reviewed ? "reviewed" : "follow_up",now,id);
    if (expected) audit(db,id,now,"inspection_outcome",expected,{actor:actor.id, reason});
    const event = audit(db,id,now,"verification_method",stored,{actor:actor.id, reason});
    if (stored === "inspection" || stored === "more_evidence") notifyIncident(db,id,`event:${event}`,stored,null,now);
    return "updated";
  });
}
