import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { evaluationUploads } from "./capture";
import { audit } from "./incidents";
import type { Actor } from "./repository";
import { database, transaction } from "./sqlite";
import { metresBetween, type LocationRecord } from "@/lib/location/model";
import type { inspectImage } from "@/lib/verify/image";
import { nearImageHash } from "@/lib/verify/hash";
import type { Findings, PhotoPreview, VisionAssessment } from "@/lib/verify/model";
import type { LocationProof } from "@/lib/routing/route";

export class MissingPhoto extends Error {}
export class PhotoStorageLimit extends Error {}
type CheckedPhoto = Awaited<ReturnType<typeof inspectImage>>;
type PhotoRow = {
  id: string; hash: string; visual_hash: string | null; metadata: string;
  geo_lat: number | null; geo_lon: number | null; assessment: string | null; assessment_hash: string | null;
  created_at: string;
};

const stagedExpiry = 8 * 60 * 60 * 1000;
export const validId = (value: unknown): value is string => typeof value === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(value);

export function prunePhase3(db = database()) {
  const now = new Date().toISOString();
  db.prepare("DELETE FROM staged_and_submitted_photos WHERE report_id IS NULL AND feedback_id IS NULL AND followup_id IS NULL AND expires_at <= ?").run(now);
  db.prepare("DELETE FROM report_drafts WHERE updated_at <= ?").run(new Date(Date.now() - stagedExpiry).toISOString());
}

export function stagePhoto(actor: Actor, image: CheckedPhoto, vision: PhotoPreview["vision"], provenance: Pick<PhotoPreview,"source"|"capturedAt"|"captureLocation"|"accuracy"> = {},
  sharing = { field: false, cluster: false, compare: false }) {
  const db = database();
  const id = randomUUID();
  const now = new Date().toISOString();
  const meta: PhotoPreview = { id, width: image.width, height: image.height, format: image.format, exif: image.exif, gps: Boolean(image.geo), vision, ...provenance };
  transaction(db, () => {
    prunePhase3(db);
    const totals = db.prepare(`SELECT COALESCE(SUM(length(bytes)), 0) AS size,
      COALESCE(SUM(CASE WHEN owner_id = ? AND report_id IS NULL AND feedback_id IS NULL AND followup_id IS NULL THEN 1 ELSE 0 END), 0) AS staged
      FROM staged_and_submitted_photos`).get(actor.id);
    if (Number(totals?.staged) >= 4 || Number(totals?.size) + image.bytes.byteLength > 100 * 1024 * 1024) throw new PhotoStorageLimit();
    db.prepare(`INSERT INTO staged_and_submitted_photos (
      id, owner_id, bytes, hash, visual_hash, metadata, geo_lat, geo_lon, expires_at, created_at, field_share, cluster_share, cluster_compare
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, actor.id, image.bytes, image.hash, image.visualHash, JSON.stringify(meta),
        image.geo?.lat ?? null, image.geo?.lon ?? null, new Date(Date.now() + stagedExpiry).toISOString(), now,
        Number(sharing.field), Number(sharing.cluster), Number(sharing.compare));
  });
  return meta;
}

export function readStaged(actor: Actor, id: string, db = database()) {
  return db.prepare(`SELECT id, hash, visual_hash, metadata, geo_lat, geo_lon, assessment, assessment_hash, created_at FROM staged_and_submitted_photos
    WHERE id = ? AND owner_id = ? AND report_id IS NULL AND feedback_id IS NULL AND followup_id IS NULL AND expires_at > ?`)
    .get(id, actor.id, new Date().toISOString()) as PhotoRow | undefined;
}

export function recordVision(actor: Actor, id: string, status: PhotoPreview["vision"], data: VisionAssessment | null, hash: string) {
  const row = readStaged(actor, id);
  if (!row) return null;
  const metadata = { ...JSON.parse(row.metadata) as PhotoPreview, vision: status };
  const saved = database().prepare(`UPDATE staged_and_submitted_photos SET metadata = ?, assessment = ?, assessment_hash = ?
    WHERE id = ? AND owner_id = ? AND report_id IS NULL AND feedback_id IS NULL AND followup_id IS NULL AND expires_at > ?`)
    .run(JSON.stringify(metadata), data && JSON.stringify(data), hash, id, actor.id, new Date().toISOString());
  return saved.changes ? { photo: metadata, assessment: data } : null;
}

export function photoFindings(db: DatabaseSync, photo: PhotoRow, location: LocationRecord, fingerprint: string): Findings {
  const exact = Boolean(db.prepare("SELECT 1 FROM staged_and_submitted_photos WHERE hash = ? AND (report_id IS NOT NULL OR feedback_id IS NOT NULL OR followup_id IS NOT NULL) LIMIT 1").get(photo.hash));
  const recent = photo.visual_hash && !exact ? db.prepare(`SELECT visual_hash FROM staged_and_submitted_photos
      WHERE (report_id IS NOT NULL OR feedback_id IS NOT NULL OR followup_id IS NOT NULL) AND visual_hash IS NOT NULL ORDER BY created_at DESC LIMIT 300`).all() : [];
  const similar = recent.some((row) => nearImageHash(photo.visual_hash!, String(row.visual_hash)));
  const distance = location.pin && photo.geo_lat !== null && photo.geo_lon !== null
    ? metresBetween(location.pin, { lat: photo.geo_lat, lon: photo.geo_lon }) : null;
  const meta = JSON.parse(photo.metadata) as PhotoPreview;
  const matches = photo.assessment_hash === fingerprint;
  return {
    ...meta, vision: !matches && meta.vision === "assessed" ? "pending" : meta.vision,
    exactDuplicate: exact, visuallySimilar: similar,
    photoLocation: distance === null ? "unavailable" : distance > (meta.source === "camera" ? 125 + (meta.accuracy ?? 0) : 500)
      ? "possible_mismatch" : "consistent",
    assessment: matches && photo.assessment ? JSON.parse(photo.assessment) : null,
  };
}

export function savePhase3(db: DatabaseSync, actor: Actor, incident: string, report: string, isNew: boolean, input: {
  location: LocationRecord; photoId: string; visionHash: string; proof: LocationProof | null;
}) {
  const photo = readStaged(actor, input.photoId, db);
  if (!photo || (!evaluationUploads() && (JSON.parse(photo.metadata) as PhotoPreview).source !== "camera")) throw new MissingPhoto();
  const location = input.location;
  const fields = [location.state, location.district, location.locality, location.address,
    location.pin?.lat ?? null, location.pin?.lon ?? null, JSON.stringify(location.gps), location.explanation] as const;
  if (isNew) db.prepare("INSERT INTO incident_locations VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(incident, ...fields);
  db.prepare(`INSERT INTO report_places (report_id, city, state, district, locality, address, lat, lon, gps_result, explanation, proof)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(report, location.city, ...fields, input.proof && JSON.stringify(input.proof));
  storePhotoEvidence(db, photo, location, input.visionHash, report);
  db.prepare("DELETE FROM report_drafts WHERE user_id = ?").run(actor.id);
}

function storePhotoEvidence(db: DatabaseSync, photo: PhotoRow, location: LocationRecord, fingerprint: string, report: string, related?: { feedback?: string; followup?: string }) {
  const findings = photoFindings(db, photo, location, fingerprint);
  db.prepare(`UPDATE staged_and_submitted_photos SET report_id = ?, feedback_id = ?, followup_id = ?, findings = ?, geo_lat = NULL, geo_lon = NULL,
    assessment = NULL, assessment_hash = NULL WHERE id = ?`).run(related ? null : report, related?.feedback ?? null, related?.followup ?? null, JSON.stringify(findings), photo.id);
  db.prepare(`INSERT INTO evidence (id, report_id, kind, media_type, storage_key, consented_at, verification_status, created_at)
    VALUES (?, ?, 'photo', 'image/jpeg', ?, ?, 'manual_review', ?)`).run(photo.id, report, photo.id, photo.created_at, photo.created_at);
}

export function attachFeedbackPhoto(db: DatabaseSync, actor: Actor, feedback: string, report: string, photoId: string, description: string, kind: "feedback" | "followup" = "feedback") {
  const photo = readStaged(actor, photoId, db);
  if (!photo || (!evaluationUploads() && (JSON.parse(photo.metadata) as PhotoPreview).source !== "camera")) throw new MissingPhoto();
  const row = db.prepare(`SELECT l.lat, l.lon, r.report_category AS category FROM reports r
    LEFT JOIN report_places l ON l.report_id = r.id WHERE r.id = ? AND r.reporter_id = ?`).get(report, actor.id);
  if (!row) throw new MissingPhoto();
  const pin = typeof row.lat === "number" && typeof row.lon === "number" ? { lat: row.lat, lon: row.lon } : null;
  const place: LocationRecord = {
    city: "", state: "", locality: "", district: "", address: "", pin, explanation: "",
    gps: { status: "manual", distance: null, accuracy: null },
  };
  storePhotoEvidence(db, photo, place, visionDigest(description, String(row.category ?? "")), report, { [kind]: feedback });
}

export function getPhoto(actor: Actor, id: string) {
  const now = new Date().toISOString();
  const row = actor.role === "officer"
    ? database().prepare("SELECT bytes FROM staged_and_submitted_photos WHERE id = ? AND (report_id IS NOT NULL OR feedback_id IS NOT NULL OR followup_id IS NOT NULL)").get(id)
    : database().prepare(`SELECT bytes FROM staged_and_submitted_photos WHERE id = ? AND owner_id = ?
      AND (report_id IS NOT NULL OR feedback_id IS NOT NULL OR followup_id IS NOT NULL OR expires_at > ?)`).get(id, actor.id, now);
  return row?.bytes as Uint8Array<ArrayBuffer> | undefined;
}

export function removePhoto(actor: Actor, id: string) {
  const db = database();
  return transaction(db, () => {
    const photo = db.prepare("SELECT report_id, feedback_id, followup_id FROM staged_and_submitted_photos WHERE id = ? AND owner_id = ?").get(id, actor.id);
    if (!photo) return false;
    if (photo.report_id || photo.feedback_id || photo.followup_id) {
      const feedback = photo.feedback_id && db.prepare("SELECT incident_id, report_id FROM resolution_feedback WHERE id = ?").get(photo.feedback_id);
      const followup = photo.followup_id && db.prepare("SELECT report_id FROM evidence_followups WHERE id = ?").get(photo.followup_id);
      const report = photo.report_id ?? (feedback ? feedback.report_id : null) ?? (followup ? followup.report_id : null);
      const incident = feedback ? feedback.incident_id :
        report && db.prepare("SELECT incident_id FROM reports WHERE id = ?").get(report)?.incident_id;
      db.prepare("DELETE FROM evidence WHERE id = ? AND kind = 'photo'").run(id);
      if (typeof incident === "string") {
        const changed = db.prepare(`UPDATE incidents SET verification = 'follow_up'
          WHERE id = ? AND verification = 'reviewed' AND operational_status <> 'closed'`).run(incident);
        if (changed.changes) audit(db, incident, new Date().toISOString(), "verification", "follow_up", {
          actor: actor.id, report: String(report), reason: "Evidence withdrawn by its owner.",
        });
      }
    }
    db.prepare("DELETE FROM staged_and_submitted_photos WHERE id = ? AND owner_id = ?").run(id, actor.id);
    return true;
  });
}

export function readDraft(actor: Actor) {
  const row = database().prepare(`SELECT payload, photo_id FROM report_drafts WHERE user_id = ? AND updated_at > ?`)
    .get(actor.id, new Date(Date.now() - stagedExpiry).toISOString());
  if (!row) return null;
  const staged = typeof row.photo_id === "string" ? readStaged(actor, row.photo_id) : undefined;
  return { payload: JSON.parse(String(row.payload)) as Record<string, unknown>,
    photo: staged ? JSON.parse(staged.metadata) as PhotoPreview : null };
}

export function writeDraft(actor: Actor, payload: Record<string, unknown>, photoId: unknown) {
  const db = database();
  transaction(db, () => {
    const photo = validId(photoId) ? readStaged(actor, photoId, db) : undefined;
    db.prepare(`INSERT INTO report_drafts VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE
      SET payload = excluded.payload, photo_id = excluded.photo_id, updated_at = excluded.updated_at`)
      .run(actor.id, JSON.stringify(payload), photo?.id ?? null, new Date().toISOString());
  });
}

export function deleteDraft(actor: Actor) {
  const db = database();
  transaction(db, () => {
    const row = db.prepare("SELECT photo_id FROM report_drafts WHERE user_id = ?").get(actor.id);
    db.prepare("DELETE FROM report_drafts WHERE user_id = ?").run(actor.id);
    if (typeof row?.photo_id === "string") db.prepare(`DELETE FROM staged_and_submitted_photos WHERE id = ?
      AND owner_id = ? AND report_id IS NULL AND feedback_id IS NULL AND followup_id IS NULL`).run(row.photo_id, actor.id);
  });
}

export function visionDigest(text: string, category: string) {
  return createHash("sha256").update(JSON.stringify([text.trim().normalize("NFC"), category])).digest("hex");
}
