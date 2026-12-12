import { randomUUID } from "node:crypto";
import type { Actor } from "./repository";
import { database, transaction } from "./sqlite";

export const evaluationUploads = () => process.env.VAANISETU_EVALUATION_UPLOADS === "1";
export const cameraWindowMs = 120_000;

export function issueCapture(actor: Actor) {
  return transaction(database(), () => {
    const db = database();
    const now = Date.now();
    db.prepare("DELETE FROM camera_challenges WHERE issued_at < ?").run(now - cameraWindowMs);
    const id = randomUUID();
    db.prepare("INSERT INTO camera_challenges VALUES (?, ?, ?)").run(id, actor.id, now);
    return id;
  });
}

export function consumeCapture(actor: Actor, id: string) {
  return Boolean(database().prepare("DELETE FROM camera_challenges WHERE id = ? AND owner_id = ? AND issued_at >= ?")
    .run(id, actor.id, Date.now() - cameraWindowMs).changes);
}
