import { MissingPhoto } from "@/lib/db/phase3";
import { savePhase4Receipt } from "@/lib/db/phase4-receipts";
import { previewTriage, resolveTriageInput } from "@/lib/db/triage";
import { privateJson, sameOriginForm } from "@/lib/http";
import { currentActor } from "@/lib/session";

export async function POST(request: Request) {
  const actor = await currentActor("citizen");
  if (!actor) return privateJson({ error: "session" }, 401);
  const result = await sameOriginForm(request);
  if (result.status !== 200) return privateJson({ error: "invalid" }, result.status);
  const entry = resolveTriageInput(actor, result.form);
  if ("error" in entry) return privateJson({ error: entry.error }, 422);
  try {
    const preview = await previewTriage(actor, entry);
    return privateJson({ candidates: preview.candidates, direction: preview.direction, semantics: preview.semantics,
      receipt: savePhase4Receipt(actor, "triage", entry.hash, preview) });
  } catch (error) {
    return error instanceof MissingPhoto ? privateJson({ error: "photoRequired" }, 422) : privateJson({ error: "storage" }, 503);
  }
}
