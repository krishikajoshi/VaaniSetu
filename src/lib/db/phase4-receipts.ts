import { randomUUID } from "node:crypto";
import type { Candidate } from "@/lib/cluster/model";
import type { LocationFields } from "@/lib/location/model";
import type { Direction, LocationProof } from "@/lib/routing/route";
import { digest } from "./intake";
import { validId } from "./phase3";
import type { Actor } from "./repository";
import { database, transaction } from "./sqlite";

export type Triage = { candidates: Candidate[]; direction: Direction; semantics: "off" | "compared" | "unavailable" };
export type TriageReceipt = Triage & { supports: Record<string, string>; draftPhoto?: string; previews?: Record<string, string> };
type Payloads = { place: LocationProof; triage: TriageReceipt };

export function locationDigest(place: LocationFields) {
  const { address, city, locality, state, district, pin } = place;
  return digest(JSON.stringify([address, city, locality, state, district, pin?.lat ?? null, pin?.lon ?? null]));
}

export function prunePhase4(db = database()) {
  db.prepare("DELETE FROM phase4_receipts WHERE expires_at <= ?").run(Date.now());
}

export function savePhase4Receipt<K extends keyof Payloads>(actor: Actor, kind: K, key: string, payload: Payloads[K]) {
  const db = database();
  const id = randomUUID();
  const ttl = (kind === "place" ? 120 : 25) * 60_000;
  transaction(db, () => {
    prunePhase4(db);
    db.prepare(`INSERT INTO phase4_receipts VALUES (?, ?, ?, ?, ?, ?)`)
      .run(id, actor.id, kind, key, JSON.stringify(payload), Date.now() + ttl);
    db.prepare(`DELETE FROM phase4_receipts WHERE user_id = ? AND kind = ? AND id NOT IN (
      SELECT id FROM phase4_receipts WHERE user_id = ? AND kind = ? ORDER BY expires_at DESC, rowid DESC LIMIT 32
    )`).run(actor.id, kind, actor.id, kind);
  });
  return id;
}

export function readPhase4Receipt<K extends keyof Payloads>(actor: Actor, kind: K, id: unknown, key: string | null) {
  if (!validId(id)) return null;
  const row = database().prepare(`SELECT payload FROM phase4_receipts
    WHERE id = ? AND user_id = ? AND kind = ? AND (? IS NULL OR digest = ?) AND expires_at > ?`).get(id, actor.id, kind, key, key, Date.now());
  return row ? JSON.parse(String(row.payload)) as Payloads[K] : null;
}
