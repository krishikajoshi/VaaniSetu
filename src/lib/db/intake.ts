import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import type { Analysis, AnalysisInput, Transcript } from "@/lib/intake/details";
import type { Actor } from "./repository";
import { database, transaction } from "./sqlite";

type Results = { speech: Transcript; analysis: Analysis };
const resultTtl = 60 * 60 * 1000;

export function digest(value: string | Uint8Array) {
  return createHash("sha256").update(value).digest("hex");
}

export function analysisDigest(input: AnalysisInput) {
  return digest(JSON.stringify([input.transcript, input.language, input.city, input.location]));
}

export function saveResult<K extends keyof Results>(actor: Actor, kind: K, data: Results[K], hash: string) {
  const db = database();
  const id = randomUUID();
  const now = Date.now();
  transaction(db, () => {
    db.prepare("DELETE FROM intake_results WHERE expires_at <= ?").run(now);
    db.prepare("INSERT INTO intake_results VALUES (?, ?, ?, ?, ?, ?)").run(id, actor.id, kind, hash, JSON.stringify(data), now + resultTtl);
  });
  return id;
}

export function getResult<K extends keyof Results>(actor: Actor, kind: K, id: unknown) {
  if (typeof id !== "string" || !/^[\da-f-]{36}$/.test(id)) return null;
  const row = database().prepare(`
    SELECT data, input_hash FROM intake_results
    WHERE id = ? AND user_id = ? AND kind = ? AND expires_at > ?
  `).get(id, actor.id, kind, Date.now()) as { data: string; input_hash: string } | undefined;
  return row ? { data: JSON.parse(row.data) as Results[K], hash: row.input_hash } : null;
}

export function findResult<K extends keyof Results>(actor: Actor, kind: K, hash: string) {
  const value = database().prepare(`SELECT id,data FROM intake_results
    WHERE user_id=? AND kind=? AND input_hash=? AND expires_at>? ORDER BY expires_at DESC LIMIT 1`)
    .get(actor.id, kind, hash, Date.now());
  return value ? { id: String(value.id), data: JSON.parse(String(value.data)) as Results[K] } : null;
}

export function takeAiBudget(actor: Actor, units: number, service = "ai") {
  const db = database();
  const minute = Math.floor(Date.now() / 60_000);
  const dayStart = minute - minute % 1440;
  const budgets = [
    { scope: `${service}:user:${actor.id}`, period: minute, max: 8 },
    { scope: `${service}:global-minute`, period: minute, max: 24 },
    { scope: `${service}:global-day`, period: dayStart, max: 160 },
  ];
  return transaction(db, () => {
    db.prepare("DELETE FROM intake_usage WHERE period < ?").run(dayStart - 1440);
    const select = db.prepare("SELECT count FROM intake_usage WHERE scope = ? AND period = ?");
    if (budgets.some(({ scope, period, max }) => Number(select.get(scope, period)?.count ?? 0) + units > max)) return false;
    const add = db.prepare(`INSERT INTO intake_usage VALUES (?, ?, ?)
      ON CONFLICT(scope, period) DO UPDATE SET count = count + excluded.count`);
    for (const { scope, period } of budgets) add.run(scope, period, units);
    return true;
  });
}

export function canShareDemoAudio() {
  const size = process.env.VAANISETU_DEMO_AUDIO_ACCESS_CODE?.length ?? 0;
  return size >= 24 && size <= 256;
}

export function pruneExpiredIntake() {
  const db = database();
  db.prepare("DELETE FROM intake_results WHERE expires_at <= ?").run(Date.now());
  db.prepare("DELETE FROM report_audio WHERE expires_at <= ?").run(new Date().toISOString());
}

export function matchesDemoAudioCode(value: string | null) {
  const code = process.env.VAANISETU_DEMO_AUDIO_ACCESS_CODE;
  return Boolean(code && canShareDemoAudio() && value && timingSafeEqual(Buffer.from(digest(code)), Buffer.from(digest(value))));
}

export function readReportAudio(actor: Actor, id: string) {
  const now = new Date().toISOString();
  const owner = actor.role === "citizen";
  return database().prepare(`
    SELECT a.audio, a.expires_at AS expiresAt FROM report_audio a JOIN reports r ON r.id = a.report_id
    WHERE a.report_id = ? AND a.expires_at > ? AND ${owner ? "r.reporter_id = ?" : "a.officer_share = 1"}
  `).get(id, now, ...(owner ? [actor.id] : [])) as { audio: Uint8Array<ArrayBuffer>; expiresAt: string } | undefined;
}

export function deleteReportAudio(actor: Actor, id: string) {
  if (actor.role !== "citizen") return false;
  const db = database();
  const result = db.prepare(`
    DELETE FROM report_audio WHERE report_id = ? AND report_id IN (SELECT id FROM reports WHERE reporter_id = ?)
  `).run(id, actor.id);
  if (result.changes) db.prepare("PRAGMA wal_checkpoint(PASSIVE)").get();
  return Boolean(result.changes);
}
