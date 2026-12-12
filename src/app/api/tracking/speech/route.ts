import { intelligence, ProviderError } from "@/lib/ai/sarvam";
import { takeAiBudget } from "@/lib/db/intake";
import { validId } from "@/lib/db/phase3";
import { database } from "@/lib/db/sqlite";
import { incidentForOfficer, reportForCitizen } from "@/lib/db/tracking";
import { privateJson, sameOriginIntake } from "@/lib/http";
import { languageCode } from "@/lib/intake/details";
import { readWav } from "@/lib/intake/request-audio";
import { maxAudioBytes } from "@/lib/intake/wav";
import { currentActor, experienceFor } from "@/lib/session";

export async function POST(request: Request) {
  const result = await sameOriginIntake(request, maxAudioBytes);
  if (result.status !== 200) return privateJson({ error: "invalid" }, result.status);
  const { form } = result;
  const purpose = form.get("purpose");
  const id = form.get("id");
  const language = languageCode(form.get("language"));
  if (!validId(id) || !language || (purpose !== "officer" && purpose !== "query" && purpose !== "feedback"))
    return privateJson({ error: "invalid" }, 422);
  const actor = await currentActor(purpose === "officer" ? "officer" : "citizen");
  if (!actor) return privateJson({ error: "missing" }, 404);
  if (form.get("micConsent") !== "yes" || form.get("externalConsent") !== "yes" || form.get("demoConsent") !== "agreed") {
    return privateJson({ error: "consent" }, 403);
  }
  try {
    const prefs = await experienceFor(actor);
    if (prefs.onboarded && !prefs.consent.includes("ai"))
      return privateJson({error:"consent"},403);
    const scoped = purpose === "officer" ?
      (form.get("scope") === "shared" ? incidentForOfficer(actor, id) : database().prepare("SELECT 1 FROM reports WHERE id = ?").get(id)) :
      language === prefs.spoken && reportForCitizen(actor, id);
    if (!scoped) return privateJson({ error: "missing" }, 404);
    const provider = intelligence();
    if (!provider) return privateJson({ error: "notConfigured" }, 503);
    const audio = await readWav(form.get("audio"));
    if (!audio) return privateJson({ error: "unsupported" }, 415);
    if (!takeAiBudget(actor, 1, "tracking")) return privateJson({ error: "limited" }, 429);
    return privateJson(await provider.transcribe(audio));
  } catch (error) {
    return privateJson({ error: error instanceof ProviderError ? error.code : "unavailable" }, 502);
  }
}
