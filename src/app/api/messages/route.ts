import { sendMessage } from "@/lib/db/messaging";
import { validId } from "@/lib/db/phase3";
import { maxOfficerMessage } from "@/lib/domain";
import { privateJson, sameOriginForm } from "@/lib/http";
import { hasIssue, languageCode, needsLanguageReview } from "@/lib/intake/details";
import { currentActor, experienceFor } from "@/lib/session";

export async function POST(request: Request) {
  const actor = await currentActor("officer");
  if (!actor) return privateJson({ error: "session" }, 401);
  const result = await sameOriginForm(request);
  if (result.status !== 200) return privateJson({ error: "invalid" }, result.status);
  const { form } = result;
  const scope = form.get("scope");
  const target = form.get("target");
  const nonce = form.get("nonce");
  const body = form.get("body")?.trim().normalize("NFC") ?? "";
  const language = languageCode(form.get("language"));
  if ((scope !== "private" && scope !== "shared") || !validId(target) || !validId(nonce) ||
    !language || !hasIssue(body) || body.length > maxOfficerMessage || form.get("confirmed") !== "yes" ||
    (needsLanguageReview(body, language) && form.get("languageConfirmed") !== "yes")) {
    return privateJson({ error: "invalid" }, 422);
  }
  try {
    const prefs = await experienceFor(actor);
    const consent = form.get("externalConsent") === "yes" && (!prefs.onboarded || prefs.consent.includes("ai"));
    const saved = sendMessage(actor, { scope, target, nonce, body, language, consent });
    if ("error" in saved) return privateJson({ error: saved.error }, saved.error === "missing" ? 404 : 409);
    return privateJson({ id: saved.id }, saved.replay ? 200 : 201);
  } catch {
    return privateJson({ error: "storage" }, 503);
  }
}
