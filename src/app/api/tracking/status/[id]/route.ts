import { intelligence } from "@/lib/ai/sarvam";
import { digest, takeAiBudget } from "@/lib/db/intake";
import { validId } from "@/lib/db/phase3";
import { citizenClosure, reportForCitizen, trackingForCitizen } from "@/lib/db/tracking";
import { audioResponse, privateJson, sameOriginForm } from "@/lib/http";
import { currentActor, experienceFor } from "@/lib/session";
import { statusReply } from "@/lib/track/status";
import { hasMp3Frames } from "@/lib/ai/mp3";
import { messagesForIncident, messageView } from "@/lib/db/messaging";

const cached = new Map<string, { until: number; audio: Promise<Uint8Array<ArrayBuffer> | null> }>();
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await currentActor("citizen");
  if (!actor || !validId(id)) return privateJson({ error: "missing" }, 404);
  const result = await sameOriginForm(request);
  if (result.status !== 200) return privateJson({ error: "invalid" }, result.status);
  try {
    const facts = trackingForCitizen(actor, id);
    if (!facts) return privateJson({ error: "missing" }, 404);
    const prefs = await experienceFor(actor);
    const language = prefs.response ?? prefs.spoken;
    const question = result.form.get("question")?.trim() ?? "";
    if (question.length > 500) return privateJson({ error: "invalid" }, 422);
    const latest = messagesForIncident(actor,facts.id,id).findLast((entry)=>Boolean(entry.origin));
    const latestUpdate = latest?.consent && prefs.consent.includes("ai") ? messageView(latest,language,true,true).preferred : null;
    const {answer,target,targets} = statusReply({...facts,latestUpdate},language,question,Boolean(citizenClosure(actor,id)?.source));
    if (result.form.get("action") === "query") {
      return privateJson({ answer,target,targets,language });
    }
    if (result.form.get("action") !== "speak" || (result.form.get("externalConsent") !== "yes" || prefs.onboarded && !prefs.consent.includes("ai"))) {
      return privateJson({ error: "consent" }, 403);
    }
    const provider = intelligence();
    if (!provider) return privateJson({ error: "notConfigured" }, 503);
    const hash = digest(JSON.stringify([facts.id, language, answer]));
    let entry = cached.get(hash);
    if (!entry || entry.until < Date.now()) {
      if (!takeAiBudget(actor, 1, "tracking")) return privateJson({ error: "limited" }, 429);
      if (cached.size >= 24) cached.delete(cached.keys().next().value!);
      entry = { until: Date.now() + 5 * 60_000, audio: provider.synthesize(answer, language).catch(() => null) };
      cached.set(hash, entry);
    }
    const bytes = await entry.audio;
    if (reportForCitizen(actor, id)?.id !== facts.id) return privateJson({ error: "missing" }, 404);
    if (bytes && hasMp3Frames(bytes)) return audioResponse(bytes, "audio/mpeg");
    if (cached.get(hash) === entry) cached.delete(hash);
    return privateJson({ error: "unavailable" }, 502);
  } catch {
    return privateJson({ error: "unavailable" }, 503);
  }
}
