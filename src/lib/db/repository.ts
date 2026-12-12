import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Category, FieldTeam, LanguageCode, Review, Role, Status } from "@/lib/domain";
import type { Analysis } from "@/lib/intake/details";
import type { LocationRecord } from "@/lib/location/model";
import { activeStageSql, type Stage, type Verification } from "@/lib/track/policy";
import { notifyReport } from "./notifications";
import { savePhase3 } from "./phase3";
import { audit, openIncident } from "./incidents";
import { checkTriage, SubmissionConflict, type SubmissionTriage } from "./triage";
import { database, transaction } from "./sqlite";

export type Actor = { id: string; role: Role; preferredLanguage?: LanguageCode };
export type FieldActor = Actor & { team: FieldTeam };
export type Report = {
  id: string; incidentId: string; ticket: string; reportCount: number; firstReportedAt: string;
  city: string; category: Category | null; incidentCategory: Category | null; status: Status; stage: Stage; verification: Verification; routing: Review;
  assignment: string | null; jurisdiction: number; priorTicket: string | null; estimatedResolution: string | null; locationProof: string | null;
  language: LanguageCode; transcript: string; createdAt: string; updatedAt: string;
  originalTranscript: string | null; detectedLanguage: string | null; selectedLanguage: string | null;
  routeKind:string|null; routeOwner:string|null;
  analysisState: "ready"|"off"|"unavailable"|null;
  location: string | null; title: string | null; englishTranslation: string | null;
  aiSummary: string | null; suggestedCategory: Category | null; suggestionSource: Analysis["source"] | null;
  locationClues: string | null; needsClarification: number; hasAudio: number;
  phase3: number; state: string | null; district: string | null; locality: string | null; address: string | null;
  lat: number | null; lon: number | null; gpsResult: string | null; gpsExplanation: string | null;
  photoId: string | null; photoFindings: string | null;
};
export type ReportInput = {
  city: string; location: string; category: Category | null; language: LanguageCode; transcript: string;
  selectedLanguage: LanguageCode; originalTranscript: string | null; detectedLanguage: string | null;
  title: string | null; analysis: Analysis; analysisState?: Report["analysisState"];
  evidence: { location: LocationRecord; photoId: string; visionHash: string };
  selection: SubmissionTriage;
  nonce: string; fingerprint: string;
  recurrence?: string;
  audio?: { data: Uint8Array; share: boolean };
};

export class AudioStorageLimit extends Error {}

const sessionHours = 8;
export const sessionMaxAge = sessionHours * 60 * 60;

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function getActor(token: string, role: Role): Actor | undefined {
  if (!/^[a-f0-9]{64}$/.test(token)) return;
  return database().prepare(`
    SELECT u.id, u.role, u.preferred_language AS preferredLanguage FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.role = ?
      AND NOT EXISTS (SELECT 1 FROM field_actors f WHERE f.user_id = u.id)
  `).get(tokenHash(token), new Date().toISOString(), role) as Actor | undefined;
}

export function getFieldActor(token: string, team: FieldTeam): FieldActor | undefined {
  if (!/^[a-f0-9]{64}$/.test(token)) return;
  return database().prepare(`SELECT u.id, u.role, f.team FROM sessions s JOIN users u ON u.id = s.user_id
    JOIN field_actors f ON f.user_id = u.id WHERE s.token_hash = ? AND s.expires_at > ? AND f.team = ?`)
    .get(tokenHash(token), new Date().toISOString(), team) as FieldActor | undefined;
}

export function createDemoSession(role: Role, team?: FieldTeam) {
  const db = database();
  const now = new Date().toISOString();
  const expiry = new Date(Date.now() + sessionMaxAge * 1000).toISOString();
  const id = randomUUID();
  const token = randomBytes(32).toString("hex");

  transaction(db, () => {
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
    db.prepare("INSERT INTO users (id, role, display_name, created_at) VALUES (?, ?, ?, ?)")
      .run(id, role, team === "field_verification" ? "Demo verification team" : team === "resolution" ? "Demo repair team"
        : role === "citizen" ? "Demo citizen" : "Demo officer", now);
    if (team) db.prepare("INSERT INTO field_actors VALUES (?, ?)").run(id, team);
    db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
      .run(tokenHash(token), id, expiry);
  });

  return token;
}

export function submittedReport(actor: Actor, nonce: string, fingerprint: string, db = database()) {
  const row = db.prepare("SELECT fingerprint, report_id FROM report_submissions WHERE user_id = ? AND nonce = ?").get(actor.id, nonce);
  if (row && row.fingerprint !== fingerprint) throw new SubmissionConflict("submissionConflict");
  return row ? String(row.report_id) : null;
}

export function createReport(reporter: Actor, input: ReportInput) {
  if (reporter.role !== "citizen") throw new Error("Citizen role required.");
  const db = database();
  return transaction(db, () => {
    const existing = submittedReport(reporter, input.nonce, input.fingerprint, db);
    if (existing) return { id: existing, replay: true };
    const id = randomUUID();
    const now = new Date().toISOString();
    const { direction, target } = checkTriage(db, reporter, input.selection);
    const { decision, request, entry } = input.selection;
    const prior = input.recurrence && db.prepare(`SELECT r.incident_id AS incident FROM reports r
      JOIN incidents i ON i.id=r.incident_id WHERE r.id=? AND r.reporter_id=? AND i.operational_status='closed'`).get(input.recurrence, reporter.id);
    if (input.recurrence && (!prior || decision !== "new" || target)) throw new SubmissionConflict("triageChanged");
    const linked = decision === "same" && Boolean(target);
    const incident = linked ? target! : openIncident(db, input.city, input.category, now, now, reporter.id);
    db.prepare(`
      INSERT INTO reports (
        id, incident_id, reporter_id, language, transcript, created_at,
        selected_language, detected_language, original_transcript, location_text,
        title, english_translation, ai_summary, suggested_category, suggestion_source, location_clues, needs_clarification,
        report_category, semantic_consent, analysis_state
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, incident, reporter.id, input.language, input.transcript, now,
      input.selectedLanguage, input.detectedLanguage, input.originalTranscript, input.location,
      input.title, input.analysis.translation, input.analysis.summary, input.analysis.category,
      input.analysis.source, JSON.stringify(input.analysis.clues), Number(input.analysis.needsClarification),
      input.category, Number(entry.semantic), input.analysisState ?? null);
    if (input.audio) {
      db.prepare("DELETE FROM report_audio WHERE expires_at <= ?").run(now);
      const used = Number(db.prepare("SELECT COALESCE(SUM(length(audio)), 0) AS used FROM report_audio").get()?.used);
      if (used + input.audio.data.byteLength > 50 * 1024 * 1024) throw new AudioStorageLimit();
      const expires = new Date(Date.now() + sessionMaxAge * 1000).toISOString();
      db.prepare("INSERT INTO report_audio VALUES (?, ?, ?, ?, ?)").run(id, input.audio.data, Number(input.audio.share), now, expires);
    }
    savePhase3(db, reporter, incident, id, !linked, { ...input.evidence, proof: entry.proof });
    const detail = { report: id, actor: reporter.id };
    if (input.recurrence && prior) {
      db.prepare("INSERT INTO report_recurrences VALUES (?,?,?)").run(id,input.recurrence,prior.incident);
      audit(db, incident, now, "recurrence", String(prior.incident), detail);
    }
    if (target) {
      const targetTicket = String(db.prepare("SELECT public_ticket FROM incidents WHERE id = ?").get(target)?.public_ticket);
      if (decision === "same" || decision === "review") {
        db.prepare("INSERT INTO report_links VALUES (?, ?, ?, ?)").run(id, target, linked ? null : incident, linked ? "linked" : "pending");
      }
      const event = audit(db, incident, now, linked ? "citizen_link" : decision === "review" ? "citizen_link_review" : "citizen_distinct", targetTicket, detail);
      if (linked) notifyReport(db, id, `event:${event}`, "link", "linked", now);
    }
    if (request) {
      db.prepare("INSERT INTO report_route_requests VALUES (?, ?, ?)").run(id, request.choice, request.reason);
      audit(db, incident, now, "routing_request", request.choice, { ...detail, reason: request.reason });
    }
    if (direction.proposed && !linked) audit(db, incident, now, "routing_proposal", direction.proposed, detail);
    db.prepare("INSERT OR IGNORE INTO subscriptions (user_id, incident_id, created_at) VALUES (?, ?, ?)")
      .run(reporter.id, incident, now);
    db.prepare("UPDATE users SET preferred_language = ? WHERE id = ?").run(input.selectedLanguage, reporter.id);
    db.prepare("UPDATE incidents SET updated_at = ?, verification = 'pending' WHERE id = ?").run(now, incident);
    db.prepare("INSERT INTO report_submissions VALUES (?, ?, ?, ?)").run(reporter.id, input.nonce, input.fingerprint, id);
    return { id, replay: false };
  });
}

export function listReports(actor: Actor): Report[] {
  const query = `
    SELECT r.id, i.id AS incidentId, i.public_ticket AS ticket, i.created_at AS firstReportedAt,
      i.estimated_resolution AS estimatedResolution, i.authority_mapping_id AS assignment,
      (SELECT kind FROM jurisdiction_decisions WHERE incident_id=i.id ORDER BY event_id DESC LIMIT 1) AS routeKind,
      (SELECT owner FROM jurisdiction_decisions WHERE incident_id=i.id ORDER BY event_id DESC LIMIT 1) AS routeOwner,
      (i.authority_mapping_id IS NOT NULL OR EXISTS (SELECT 1 FROM incident_work w WHERE w.incident_id=i.id AND w.jurisdiction_confirmed=1)) AS jurisdiction,
      (SELECT old.public_ticket FROM report_recurrences x JOIN incidents old ON old.id=x.prior_incident_id WHERE x.report_id=r.id) AS priorTicket, l.proof AS locationProof,
      (SELECT count(*) FROM reports WHERE incident_id = i.id) AS reportCount,
      COALESCE(l.city, i.city) AS city, r.report_category AS category, i.category AS incidentCategory,
      i.status, ${activeStageSql} AS stage, i.verification, i.routing_status AS routing, r.language,
      r.transcript, r.created_at AS createdAt, i.updated_at AS updatedAt,
      r.selected_language AS selectedLanguage, r.detected_language AS detectedLanguage,
      r.original_transcript AS originalTranscript, r.location_text AS location, r.title,
      r.english_translation AS englishTranslation, r.ai_summary AS aiSummary, r.analysis_state AS analysisState,
      r.suggested_category AS suggestedCategory, r.suggestion_source AS suggestionSource,
      r.location_clues AS locationClues, r.needs_clarification AS needsClarification,
      EXISTS (SELECT 1 FROM report_audio a WHERE a.report_id = r.id AND a.expires_at > ?
        ${actor.role === "officer" ? "AND a.officer_share = 1" : ""}) AS hasAudio
      , l.report_id IS NOT NULL AS phase3, l.state, l.district, l.locality, l.address, l.lat, l.lon,
      l.gps_result AS gpsResult, l.explanation AS gpsExplanation, p.id AS photoId, p.findings AS photoFindings
    FROM reports r JOIN incidents i ON i.id = r.incident_id
    LEFT JOIN report_places l ON l.report_id = r.id
    LEFT JOIN staged_and_submitted_photos p ON p.report_id = r.id
  `;
  const list = database().prepare(`${query}
    ${actor.role === "citizen" ? "WHERE r.reporter_id = ?" : ""}
    ORDER BY r.created_at DESC, r.id DESC
  `);
  const now = new Date().toISOString();
  return (actor.role === "citizen" ? list.all(now, actor.id) : list.all(now)) as Report[];
}

