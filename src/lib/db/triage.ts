import type { DatabaseSync } from "node:sqlite";
import { compareLocations, matchPolicy, rankIncident } from "@/lib/cluster/match";
import type { Candidate, Decision, ExistingIncident, IntakeIdentity } from "@/lib/cluster/model";
import { compareSemantic, semanticKey } from "@/lib/cluster/semantic";
import type { Stage } from "@/lib/track/policy";
import { categories, type LanguageCode, type Status } from "@/lib/domain";
import { compareClusterPhotos } from "@/lib/cluster/visual";
import { visionProvider } from "@/lib/verify/vision";
import { hasPlace, complaintTitle, localAnalysis, normalizeInput } from "@/lib/intake/details";
import { locationClues } from "@/lib/location/clues";
import { compareGps, parseGps, parseLocation, readJson } from "@/lib/location/model";
import { missingLocationFields } from "@/lib/location/validation";
import { evidenceFlags, proposeRoute, type RouteRequest } from "@/lib/routing/route";
import { analysisDigest, digest, getResult, takeAiBudget } from "./intake";
import { MissingPhoto, photoFindings, readStaged, validId, visionDigest } from "./phase3";
import { locationDigest, readPhase4Receipt, type TriageReceipt } from "./phase4-receipts";
import type { Actor } from "./repository";
import { storedPreferences } from "./preferences";
import { database } from "./sqlite";

type Form = { get(field: string): unknown };

export class SubmissionConflict extends Error {
  constructor(readonly code: "triageRequired" | "triageChanged" | "alreadyLinked" | "submissionConflict" | "routeChoice") {
    super(code);
  }
}

export function resolveTriageInput(actor: Actor, form: Form) {
  const input = normalizeInput(form);
  const category = categories.find((value) => value === form.get("category")) ?? null;
  if (!input || (form.get("category") && !category)) return { error: "invalid" } as const;

  const photoId = form.get("photoId");
  if (!validId(photoId)) return { error: "photoRequired" } as const;
  const place = parseLocation(readJson(form.get("place")));
  const proof = place && readPhase4Receipt(actor, "place", form.get("locationReceipt"), locationDigest(place));
  if (!place || missingLocationFields(place, Boolean(proof)).length ||
    (place.district && !hasPlace(place.district, 100)) || !hasPlace(input.city, 80) || !hasPlace(input.location) ||
    place.city !== input.city || place.address !== input.location || form.get("locationConfirmed") !== "yes") {
    return { error: "placeRequired" } as const;
  }
  const gps = compareGps(place.pin, form.get("gpsConsent") === "yes" ? parseGps(readJson(form.get("gps"))) : null);
  const detail = form.get("explanation");
  const explanation = typeof detail === "string" ? detail.trim() : "";
  if (explanation.length > 500) return { error: "invalid" } as const;
  const location = { ...place, gps, explanation };

  const resultId = form.get("analysisReceipt");
  const received = getResult(actor, "analysis", resultId);
  if (resultId && (!received || ![analysisDigest(input), analysisDigest({ ...input, city: "", location: "" })].includes(received.hash))) {
    return { error: "expired" } as const;
  }
  const source = received?.data ?? localAnalysis(input);
  const clues = locationClues(source.clues, [input.transcript, place.address, place.city, place.locality], [place.address, place.city, place.locality]);
  const analysis = { ...source, clues };

  const recurrence = form.get("recurrence");
  const semantic = !recurrence && form.get("semanticConsent") === "yes" && form.get("demoConsent") === "agreed";
  const hash = digest(JSON.stringify([recurrence || null, analysisDigest(input), category, photoId, locationDigest(place), gps, explanation,
    received?.hash ?? null, analysis.translation, analysis.needsClarification, clues, proof, semantic]));
  return { input, category, analysis, location, photoId, proof, semantic, hash, recurrence };
}

type Basis = Exclude<ReturnType<typeof resolveTriageInput>, { error: string }>;
type MatchRow = {
  incidentId: string; reportId: string; ticket: string; status: Status; stage: Stage; reportedAt: string; lastReported: string;
  count: number; estimated: string | null; city: string; state: string; district: string; locality: string; address: string;
  lat: number | null; lon: number | null; language: LanguageCode; transcript: string; translation: string | null;
  clues: string | null; gpsStatus: string | null; accuracy: number | null; proof: string | null;
  consent: number; hash: string | null; visual: string | null;
};

function existingReports(db: DatabaseSync, draft: IntakeIdentity) {
  const settings = matchPolicy();
  const now = Date.now();
  const cutoff = new Date(now - settings.days * 86_400_000).toISOString();
  const point = draft.place.pin;
  const source = db.prepare(`
    SELECT i.id AS incidentId, r.id AS reportId, i.public_ticket AS ticket, i.status, i.operational_status AS stage, i.created_at AS reportedAt,
      MAX(i.created_at, r.created_at, COALESCE(i.reopened_at, r.created_at)) AS lastReported,
      (SELECT count(*) FROM reports WHERE incident_id = i.id) AS count, i.estimated_resolution AS estimated,
      l.city, l.state, l.district, l.locality, l.address, l.lat, l.lon,
      r.language, r.transcript, r.english_translation AS translation, r.location_clues AS clues,
      json_extract(l.gps_result, '$.status') AS gpsStatus, json_extract(l.gps_result, '$.accuracy') AS accuracy, l.proof, r.semantic_consent AS consent, p.hash, p.visual_hash AS visual
    FROM incidents i JOIN reports r ON r.incident_id = i.id JOIN report_places l ON l.report_id = r.id
    LEFT JOIN staged_and_submitted_photos p ON p.report_id = r.id
    WHERE i.category = ? AND i.operational_status <> 'closed' AND i.status <> 'resolved' AND MAX(r.created_at, COALESCE(i.reopened_at, r.created_at)) >= ?
      AND NOT EXISTS (SELECT 1 FROM report_links WHERE origin_id = i.id AND state = 'pending')
      AND (? IS NULL OR l.lat IS NULL OR (abs(l.lat - ?) <= 0.035 AND abs(l.lon - ?) <= 0.035))
    ORDER BY r.created_at DESC LIMIT 750
  `).all(draft.category, cutoff, point?.lat ?? null, point?.lat ?? null, point?.lon ?? null) as MatchRow[];
  const eligible: (ExistingIncident & { proof: string | null })[] = source.map((r) => ({
    id: r.incidentId, reportId: r.reportId, ticket: r.ticket, status: r.status, stage: r.stage, reportedAt: r.reportedAt,
    activeAt: r.lastReported, reportCount: r.count, estimatedResolution: r.estimated, category: draft.category,
    place: { city: r.city, state: r.state, locality: r.locality, district: r.district, address: r.address,
      pin: r.lat === null || r.lon === null ? null : { lat: r.lat, lon: r.lon } },
    language: r.language, transcript: r.transcript, translation: r.translation,
    clues: locationClues(readJson(r.clues), [r.transcript, r.address, r.city, r.locality], [r.address, r.city, r.locality]),
    photoHash: r.hash, visualHash: r.visual, semanticConsent: Boolean(r.consent),
    proof: r.proof, pinAccuracy: r.gpsStatus === "consistent" ? r.accuracy : null,
    locationUncertain: r.gpsStatus === "mismatch" || r.gpsStatus === "inaccurate",
  }));
  return { eligible: eligible.filter((row) => compareLocations(draft, row, settings, now)), now, settings };
}

function identity(db: DatabaseSync, actor: Actor, entry: Basis) {
  const photo = readStaged(actor, entry.photoId, db);
  if (!photo) throw new MissingPhoto();
  const draft: IntakeIdentity = {
    ...entry.input, category: entry.category, place: entry.location, translation: entry.analysis.translation,
    clues: entry.analysis.clues, pinAccuracy: entry.location.gps.status === "consistent" ? entry.location.gps.accuracy : null,
    locationUncertain: ["mismatch", "inaccurate"].includes(entry.location.gps.status), photoHash: photo.hash, visualHash: photo.visual_hash,
  };
  return { draft, photo };
}

function bestCandidates(results: NonNullable<ReturnType<typeof rankIncident>>[]) {
  const supports: Record<string, string> = {};
  const candidates: Candidate[] = [];
  for (const { candidate, reportId } of results.sort((a, b) => b.score - a.score)) {
    if (Object.hasOwn(supports, candidate.id)) continue;
    supports[candidate.id] = reportId;
    candidates.push(candidate);
    if (candidates.length >= 3) break;
  }
  return { candidates, supports };
}

type ComparisonPhoto = { id: string; owner: string; hash: string; share: number; compare: number };
function comparisonPhotos(db: DatabaseSync, draftId: string, reportId: string) {
  const select = "SELECT id, owner_id AS owner, hash, cluster_share AS share, cluster_compare AS compare FROM staged_and_submitted_photos";
  return {
    draft: db.prepare(select + " WHERE id=?").get(draftId) as ComparisonPhoto | undefined,
    prior: db.prepare(select + " WHERE report_id=?").get(reportId) as ComparisonPhoto | undefined,
  };
}

function publicLandmark(proof: string | null) {
  const place = readJson(proof) as Partial<{ type: string; feature: string }> | null;
  const label = typeof place?.feature === "string" && place.feature.split(",")[0].trim();
  // Only a provider-sourced street name or a clearly public named landmark.
  if (!label || !/^[\p{L}\p{M} .'’()-]{3,72}$/u.test(label)) return null;
  return place?.type === "street" ||
    place?.type === "amenity" && /university|college|library|station|public park|museum|hospital/iu.test(label) ? label : null;
}

export function duplicatePreview(actor: Actor, receiptId: string, incident: string) {
  const receipt = readPhase4Receipt(actor, "triage", receiptId, null);
  if (!receipt?.draftPhoto || !receipt.candidates.some((row) => row.id === incident && row.preview) ||
    !readStaged(actor, receipt.draftPhoto)) return;
  return database().prepare(`SELECT p.bytes FROM staged_and_submitted_photos p JOIN reports r ON r.id=p.report_id
    JOIN incidents i ON i.id=r.incident_id WHERE p.id=? AND p.cluster_share=1
    AND r.id=? AND i.id=? AND i.status <> 'resolved' AND i.operational_status <> 'closed'`)
    .get(receipt.previews?.[incident] ?? null, receipt.supports?.[incident] ?? null, incident)?.bytes as Uint8Array<ArrayBuffer> | undefined;
}

function textForSemantic(report: IntakeIdentity) {
  return report.language === "en-IN" ? report.transcript : report.translation ?? report.transcript;
}

export async function previewTriage(actor: Actor, entry: Basis): Promise<TriageReceipt> {
  const db = database();
  const { draft, photo } = identity(db, actor, entry);
  const { eligible, settings, now } = entry.recurrence ? { eligible: [], settings: matchPolicy(), now: Date.now() } : existingReports(db, draft);
  const findings = photoFindings(db, photo, entry.location, visionDigest(draft.transcript, draft.category ?? ""));
  const flags = evidenceFlags(findings);
  if (entry.analysis.needsClarification) flags.push("clarify");
  const direction = proposeRoute(entry.location, entry.category, entry.proof, flags, draft.transcript);
  const key = semanticKey();
  const pairs = [];
  const planned = new Set<string>();
  if (entry.semantic && key) {
    for (const row of eligible) {
      if (!row.semanticConsent || planned.has(row.id)) continue;
      pairs.push({ id: row.reportId, incoming: textForSemantic(draft), existing: textForSemantic(row) });
      planned.add(row.id);
      if (pairs.length === 3) break;
    }
  }
  const opinions = key ? await compareSemantic(pairs, key, () => takeAiBudget(actor, 1, "cluster")) : new Map();
  const matches = bestCandidates((entry.recurrence ? [] : eligible).flatMap((row) => rankIncident(draft, row, settings, now, opinions.get(row.reportId)) ?? []));
  const previews: Record<string,string> = {};
  let comparisonUsed = false;
  const provider = visionProvider();
  for (const candidate of matches.candidates) {
    const row = eligible.find((report) => report.reportId === matches.supports[candidate.id])!;
    candidate.title = complaintTitle(textForSemantic(row),candidate.category) ?? undefined;
    candidate.landmark = publicLandmark(row.proof);
    candidate.alreadyLinked = Boolean(db.prepare("SELECT 1 FROM reports WHERE incident_id=? AND reporter_id=?").get(row.id,actor.id));
    const pair = comparisonPhotos(db,photo.id,row.reportId);
    if (pair.prior?.share) {
      candidate.preview = true;
      previews[candidate.id] = pair.prior.id;
    }
    candidate.photoComparison = "unavailable";
    if (!pair.draft || !pair.prior || !candidate.nearPin) continue;
    const consented = pair.draft.compare && pair.prior.compare &&
      storedPreferences(actor)?.consent.includes("vision") &&
      storedPreferences({ id:pair.prior.owner, role:"citizen" })?.consent.includes("vision");
    if (pair.draft.hash === pair.prior.hash && (pair.prior.share || consented)) {
      candidate.photoComparison = "exact_reuse";
    } else if (provider && consented && !comparisonUsed) {
      comparisonUsed = true;
      const incoming = db.prepare("SELECT bytes FROM staged_and_submitted_photos WHERE id=? AND owner_id=?").get(photo.id,actor.id)?.bytes;
      const existing = db.prepare("SELECT bytes FROM staged_and_submitted_photos WHERE id=?").get(pair.prior.id)?.bytes;
      if (incoming instanceof Uint8Array && existing instanceof Uint8Array)
        candidate.photoComparison = await compareClusterPhotos(provider,candidate.category,
          {hash:pair.draft.hash, bytes:incoming}, {hash:pair.prior.hash, bytes:existing}, () => takeAiBudget(actor,1,"vision"));
    }
    if (candidate.photoComparison === "mismatch") candidate.quality = "review";
  }
  return { ...matches, draftPhoto:photo.id, previews, direction, semantics: opinions.size ? "compared" : entry.semantic && (!key || pairs.length) ? "unavailable" : "off" };
}

export type SubmissionTriage = {
  entry: Basis; receipt: unknown; decision: Decision; target: string | null; request: RouteRequest | null;
};

export function getDecision(form: Form): Decision | null {
  const value = form.get("clusterDecision");
  if (!value || value === "new") return "new";
  return value === "same" || value === "review" || value === "different" ? value : null;
}

export function getRouteRequest(form: Form): RouteRequest | null | false {
  const choice = form.get("routeChoice");
  const reason = form.get("routeReason");
  if ((choice && typeof choice !== "string") || (reason && typeof reason !== "string")) return false;
  const detail = typeof reason === "string" ? reason.trim() : "";
  if (detail.length > 500) return false;
  if (!choice && !detail) return null;
  return { choice: typeof choice === "string" && choice ? choice : "manual", reason: detail };
}

export function checkTriage(db: DatabaseSync, actor: Actor, selection: SubmissionTriage) {
  const { entry, receipt, decision, target, request } = selection;
  const previous = readPhase4Receipt(actor, "triage", receipt, entry.hash);
  if (receipt && !previous) throw new SubmissionConflict("triageChanged");
  const { draft, photo } = identity(db, actor, entry);
  const { eligible, now, settings } = entry.recurrence ? { eligible: [], settings: matchPolicy(), now: Date.now() } : existingReports(db, draft);
  const offered = previous?.candidates.find((candidate) => candidate.id === target);
  if (decision !== "new" && (!offered || !target)) throw new SubmissionConflict("triageRequired");
  if (decision === "new" && !previous && eligible.some((row) => rankIncident(draft, row, settings, now)?.candidate.quality === "probable")) {
    throw new SubmissionConflict("triageRequired");
  }
  if (decision === "new" && previous) {
    const shown = new Set(previous.candidates.map((candidate) => candidate.id));
    if (previous.candidates.length || eligible.some((row) => !shown.has(row.id) &&
      rankIncident(draft, row, settings, now)?.candidate.quality === "probable")) throw new SubmissionConflict("triageRequired");
  }
  if ((decision === "same" || decision === "review") && offered) {
    const supportingReport = eligible.find((row) => row.id === target && row.reportId === previous?.supports?.[offered.id]);
    const fresh = supportingReport && rankIncident(draft, supportingReport, settings, now,
      offered.method === "semantic" && supportingReport.semanticConsent ? "similar" : undefined);
    if (!fresh || (decision === "same" && (offered.quality !== "probable" || fresh.candidate.quality !== "probable"))) {
      throw new SubmissionConflict("triageChanged");
    }
    if (decision === "same" && db.prepare("SELECT 1 FROM reports WHERE incident_id = ? AND reporter_id = ?").get(target, actor.id)) {
      throw new SubmissionConflict("alreadyLinked");
    }
  }

  const flags = evidenceFlags(photoFindings(db, photo, entry.location, visionDigest(draft.transcript, draft.category ?? "")));
  if (entry.analysis.needsClarification) flags.push("clarify");
  if (request) flags.push("citizen");
  const direction = proposeRoute(entry.location, entry.category, entry.proof, flags, draft.transcript);
  if (request && request.choice !== "manual" && !direction.options.includes(request.choice)) {
    throw new SubmissionConflict("routeChoice");
  }
  return { direction, target: offered?.id ?? null };
}

export function submissionFingerprint(form: Form, wav: Uint8Array | null) {
  const fields = ["transcript", "language", "selectedLanguage", "city", "location", "category", "title", "photoId", "place",
    "gps", "gpsConsent", "explanation", "speechReceipt", "analysisReceipt", "retainAudio", "shareAudio", "micConsent", "demoConsent",
    "confirmed", "locationConfirmed", "languageAcknowledged", "locationReceipt", "clusterDecision", "clusterTarget",
    "semanticConsent", "routeChoice", "routeReason"];
  if (form.get("recurrence")) fields.push("recurrence");
  return digest(JSON.stringify([...fields.map((field) => typeof form.get(field) === "string" ? form.get(field) : ""), wav && digest(wav)]));
}
