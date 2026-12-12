import type { SpeechSynthesis, Translation } from "@/lib/ai/providers";
import { hasMp3Frames } from "@/lib/ai/mp3";
import { randomUUID } from "node:crypto";
import { intelligence } from "@/lib/ai/sarvam";
import type { LanguageCode } from "@/lib/domain";
import { digest, takeAiBudget } from "./intake";
import { notifyIncident, notifyReport } from "./notifications";
import type { Actor } from "./repository";
import { storedPreferences } from "./preferences";
import { database, transaction } from "./sqlite";

type Provider = Translation & SpeechSynthesis;
export type Scope = "shared" | "private";
export type RenderState = "ready" | "pending" | "unavailable" | "needsConsent";
export type MessageRecord = {
  id: string; reportId: string | null; incidentId: string | null; language: LanguageCode;
  body: string; english: string | null; at: string; consent: number;
  origin: "field_completion" | "field_progress" | null;
};
export type MessageView = {
  id: string; revision: string; scope: Scope; language: LanguageCode; body: string; at: string; preferred: string | null; english: string | null;
  translationStatus: RenderState; englishStatus: RenderState; audioStatus: RenderState;
  origin: MessageRecord["origin"];
};
type MessageInput = { scope: Scope; target: string; language: LanguageCode; body: string; consent: boolean; nonce: string };
type Rendering = { state: "ready" | "working" | "unavailable"; text: string | null; audio: Uint8Array<ArrayBuffer> | null; updated_at: number; attempts:number };
type RenderingKind = "text" | "audio";

const audioTtl = 7 * 24 * 60 * 60_000;
const audioCapacity = 32 * 1024 * 1024;
const retryMs = 6000;
const autoAttempts = 2;
const leaseMs = 45_000;
const projection = `m.id, m.report_id AS reportId, m.incident_id AS incidentId, m.language, m.body,
  m.english_translation AS english, m.created_at AS at, m.processing_consent AS consent,
  CASE WHEN EXISTS (SELECT 1 FROM field_reports f WHERE f.message_id = m.id AND f.outcome = 'completed') THEN 'field_completion'
    WHEN EXISTS (SELECT 1 FROM field_updates u WHERE u.message_id = m.id) THEN 'field_progress' END AS origin`;
const inspectionPrivate = `NOT EXISTS (SELECT 1 FROM field_reports f WHERE f.message_id = m.id AND f.outcome != 'completed')`;
const access = `${inspectionPrivate} AND (EXISTS (SELECT 1 FROM reports r WHERE r.id = m.report_id AND r.reporter_id = ?)
  OR EXISTS (SELECT 1 FROM subscriptions s JOIN reports r ON r.incident_id = s.incident_id AND r.reporter_id = s.user_id
    WHERE s.incident_id = m.incident_id AND s.user_id = ?))`;
const version = (message: MessageRecord) => digest(JSON.stringify(["v1", message.language, message.body]));

export function readMessage(actor: Actor, id: string, db = database()) {
  const sql = `SELECT ${projection} FROM messages m WHERE m.id = ?${actor.role === "citizen" ? ` AND ${access}` : ""}`;
  return db.prepare(sql).get(id, ...(actor.role === "citizen" ? [actor.id, actor.id] : [])) as MessageRecord | undefined;
}

export function messagesForIncident(actor: Actor, incident: string, report: string) {
  const sql = `SELECT ${projection} FROM messages m WHERE (m.report_id = ? OR m.incident_id = ?)
    ${actor.role === "citizen" ? `AND ${access}` : ""} ORDER BY m.created_at, m.rowid`;
  return database().prepare(sql).all(report, incident, ...(actor.role === "citizen" ? [actor.id, actor.id] : [])) as MessageRecord[];
}

export function officerMessages(actor: Actor, incident: string) {
  if (actor.role !== "officer") return [];
  return database().prepare(`SELECT ${projection} FROM messages m WHERE ${inspectionPrivate}
    AND (m.incident_id = ? OR m.report_id IN (SELECT id FROM reports WHERE incident_id = ?)) ORDER BY m.created_at, m.rowid`)
    .all(incident,incident) as MessageRecord[];
}

export function sendMessage(actor: Actor, input: MessageInput) {
  if (actor.role !== "officer") return { error: "missing" } as const;
  const db = database();
  return transaction(db, () => {
    const fingerprint = digest(JSON.stringify([input.scope, input.target, input.language, input.body, input.consent]));
    const previous = db.prepare("SELECT message_id, fingerprint FROM message_requests WHERE author_id = ? AND nonce = ?")
      .get(actor.id, input.nonce);
    if (previous) return previous.fingerprint === fingerprint
      ? { id: String(previous.message_id), replay: true } as const : { error: "changed" } as const;
    const target = input.scope === "private"
      ? db.prepare("SELECT incident_id FROM reports WHERE id = ?").get(input.target)
      : db.prepare("SELECT incident_id FROM reports WHERE incident_id = ? LIMIT 1").get(input.target);
    if (!target) return { error: "missing" } as const;

    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO messages (id, report_id, incident_id, author_id, language, body, created_at, processing_consent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, input.scope === "private" ? input.target : null,
        input.scope === "shared" ? input.target : null, actor.id, input.language, input.body, now, Number(input.consent));
    db.prepare("INSERT INTO message_requests VALUES (?, ?, ?, ?)").run(actor.id, input.nonce, fingerprint, id);
    if (input.scope === "shared") notifyIncident(db, input.target, `message:${id}`, "shared_reply", null, now);
    else notifyReport(db, input.target, `message:${id}`, "private_reply", null, now);
    return { id, replay: false } as const;
  });
}

function readRendering(message: MessageRecord, language: LanguageCode, kind: RenderingKind, db = database()) {
  const fields = kind === "audio" ? "CASE WHEN state='ready' AND COALESCE(length(audio),0)<100 THEN 'unavailable' ELSE state END AS state, NULL AS text, NULL AS audio, updated_at, attempts" : "state, text, NULL AS audio, updated_at, attempts";
  const row = db.prepare(`SELECT ${fields} FROM message_renderings WHERE message_id = ? AND version = ? AND language = ? AND kind = ?`)
    .get(message.id, version(message), language, kind) as Rendering | undefined;
  if (kind === "audio" && row?.state === "ready" && row.updated_at < Date.now() - audioTtl) return undefined;
  return row;
}

function knownText(message: MessageRecord, target: LanguageCode, db = database()) {
  if (message.language === target) return message.body;
  return (target === "en-IN" ? message.english : null) ?? readRendering(message, target, "text", db)?.text ?? null;
}

function renderState(row: Rendering | undefined, consent: number, configured: boolean): RenderState {
  if (!consent) return "needsConsent";
  if (row?.state === "ready") return "ready";
  if (!configured) return "unavailable";
  if (row?.state === "unavailable" && row.attempts >= autoAttempts) return "unavailable";
  if (row?.state === "working" && row.attempts >= autoAttempts && Date.now() - row.updated_at >= leaseMs) return "unavailable";
  return "pending";
}

export function messageView(message: MessageRecord, language: LanguageCode, configured = Boolean(intelligence()), recipientConsent = false): MessageView {
  const preferred = knownText(message, language);
  const english = language === "en-IN" ? preferred : knownText(message, "en-IN");
  const consent = recipientConsent ? message.consent : 0;
  return {
    id: message.id, revision: version(message), scope: message.reportId ? "private" : "shared", language: message.language, body: message.body, at: message.at,
    preferred, english, origin:message.origin,
    translationStatus: preferred ? "ready" : renderState(readRendering(message, language, "text"), consent, configured),
    englishStatus: english ? "ready" : renderState(readRendering(message, "en-IN", "text"), consent, configured),
    audioStatus: preferred && preferred.length > 2500 ? "unavailable" :
      renderState(readRendering(message, language, "audio"), consent, configured),
  };
}

export function pruneVoiceCache(db = database()) {
  db.prepare("DELETE FROM message_renderings WHERE kind = 'audio' AND updated_at < ?").run(Date.now() - audioTtl);
}

async function render(actor: Actor, message: MessageRecord, language: LanguageCode, kind: RenderingKind, produce: () => Promise<string | Uint8Array<ArrayBuffer>>, manual = false) {
  const db = database();
  const args = [message.id, version(message), language, kind] as const;
  const token = randomUUID();
  const now = Date.now();
  const leased = transaction(db, () => {
    const row = readRendering(message, language, kind, db);
    const cachedAudio = row?.state === "ready" && kind === "audio" && manual
      ? db.prepare("SELECT audio FROM message_renderings WHERE message_id=? AND version=? AND language=? AND kind=?").get(...args)?.audio
      : undefined;
    const brokenAudio = cachedAudio instanceof Uint8Array && !hasMp3Frames(cachedAudio);
    if (row?.state === "ready" && !brokenAudio || (row?.state === "working" && now - row.updated_at < leaseMs) ||
      (row?.state === "unavailable" && now - row.updated_at < retryMs) ||
      (row && !manual && row.attempts >= autoAttempts)) return false;
    return Boolean(db.prepare(`INSERT INTO message_renderings (message_id, version, language, kind, state, updated_at, attempt, attempts)
      VALUES (?, ?, ?, ?, 'working', ?, ?, ?) ON CONFLICT(message_id,version,language,kind)
      DO UPDATE SET state = 'working', text = NULL, audio = NULL, updated_at = excluded.updated_at, attempt = excluded.attempt, attempts = excluded.attempts`)
      .run(...args, now, token, (row?.attempts ?? 0) + 1).changes);
  });
  if (!leased) return;

  let output: string | Uint8Array<ArrayBuffer> | null = null;
  try {
    if (takeAiBudget(actor, 1, "tracking")) output = await produce();
  } catch {
    // The original is always readable. Retry is bounded by the cache lease and budget.
  }
  transaction(db, () => {
    if (typeof output === "object" && output) {
      pruneVoiceCache(db);
      const used = Number(db.prepare("SELECT COALESCE(sum(length(audio)), 0) AS used FROM message_renderings WHERE kind = 'audio'").get()?.used);
      if (!hasMp3Frames(output) || used + output.byteLength > audioCapacity) output = null;
    }
    db.prepare(`UPDATE message_renderings SET state = ?, text = ?, audio = ?, updated_at = ?, attempt = NULL
      WHERE message_id = ? AND version = ? AND language = ? AND kind = ? AND attempt = ?`)
      .run(output ? "ready" : "unavailable", typeof output === "string" ? output : null, typeof output === "object" ? output : null,
        Date.now(), ...args, token);
  });
}

export async function requestRendering(actor: Actor, id: string, language: LanguageCode, action: "translate" | "audio" | "auto",
  provider: Provider | null = intelligence()) {
  const message = readMessage(actor, id);
  if (!message) return null;
  const permitted = () => Boolean(storedPreferences(actor)?.consent.includes("ai"));
  const stillAuthorized = () => permitted() && Boolean(readMessage(actor,id));
  const manual = action !== "auto";
  if (provider && message.consent && permitted()) {
    await Promise.all([...new Set<LanguageCode>([language,"en-IN"])].map(async (target) => {
      if (!knownText(message,target)) await render(actor,message,target,"text",
        () => provider.translate(message.body,message.language,target),manual);
    }));
    const text = knownText(message,language);
    if (action !== "translate" && text && text.length <= 2500 && stillAuthorized()) {
      await render(actor,message,language,"audio",() => provider.synthesize(text,language),manual);
    }
  }
  return readMessage(actor,id) ? messageView(message,language,Boolean(provider),permitted()) : null;
}

export function readMessageAudio(actor: Actor, id: string, language: LanguageCode) {
  const db = database();
  const message = readMessage(actor, id, db);
  if (!message?.consent) return null;
  const row = db.prepare(`SELECT audio FROM message_renderings WHERE message_id = ? AND version = ?
    AND language = ? AND kind = 'audio' AND state = 'ready' AND updated_at >= ?`)
    .get(id, version(message), language, Date.now() - audioTtl);
  const bytes = row?.audio as Uint8Array<ArrayBuffer> | undefined;
  return bytes && hasMp3Frames(bytes) ? bytes : undefined;
}
