import { intelligence } from "@/lib/ai/sarvam";
import { MissingPhoto, validId, visionDigest } from "@/lib/db/phase3";
import { canShareDemoAudio, digest, getResult } from "@/lib/db/intake";
import { AudioStorageLimit, createReport, submittedReport } from "@/lib/db/repository";
import { getDecision, getRouteRequest, resolveTriageInput, SubmissionConflict, submissionFingerprint } from "@/lib/db/triage";
import { privateJson, redirectTo, sameOriginIntake } from "@/lib/http";
import { complaintTitle, hasPlace, languageCode, maxTitle, needsLanguageReview, normalizeInput } from "@/lib/intake/details";
import { readWav } from "@/lib/intake/request-audio";
import { maxAudioBytes } from "@/lib/intake/wav";
import { currentActor, experienceFor } from "@/lib/session";

export async function POST(request: Request) {
  const json = request.headers.get("accept") === "application/json";
  function invalid(error: string, status = 422) {
    return json ? privateJson({ error }, status) : redirectTo(`/citizen?error=${error}#new-report`);
  }

  const result = await sameOriginIntake(request, maxAudioBytes);
  if (result.status !== 200) return privateJson({ error: [413, 415].includes(result.status) ? "unsupported" : "invalid" }, result.status);
  try {
    const actor = await currentActor("citizen");
    if (!actor) return json ? privateJson({ error: "session" }, 401) : redirectTo("/demo?role=citizen");

    const { form } = result;
    const preference = languageCode(form.get("selectedLanguage"));
    const titleField = form.get("title");
    const title = typeof titleField === "string" ? titleField.trim() : "";
    const basic = normalizeInput(form);
    if (!basic || !hasPlace(basic.city, 80) || !hasPlace(basic.location) || !preference ||
      title.length > maxTitle || form.get("demoConsent") !== "agreed" || form.get("confirmed") !== "yes") {
      return invalid("invalid");
    }

    const photoId = form.get("photoId");
    if (!validId(photoId)) return invalid("photoRequired");
    const nonce = form.get("submissionKey") || photoId;
    if (!validId(nonce)) return invalid("invalid");
    const retain = form.get("retainAudio") === "yes";
    const share = form.get("shareAudio") === "yes";
    const wav = retain ? await readWav(form.get("audio")) : null;
    if (retain && (!wav || form.get("micConsent") !== "yes")) return invalid("unsupported");
    if (share && (!retain || !canShareDemoAudio())) return invalid("audioAccess");

    function respond(id: string, replay: boolean) {
      const location = `/citizen?saved=1#report-${id}`;
      const response = json ? privateJson({ location }, replay ? 200 : 201) : redirectTo(location);
      response.headers.set("Set-Cookie", `vaanisetu_language=${preference}; Path=/; Max-Age=31536000; SameSite=Lax${result.secure ? "; Secure" : ""}`);
      return response;
    }

    const fingerprint = submissionFingerprint(form, wav);
    const existing = submittedReport(actor, nonce, fingerprint);
    if (existing) return respond(existing, true);
    const entry = resolveTriageInput(actor, form);
    if ("error" in entry) return invalid(entry.error ?? "invalid");
    const { input, category } = entry;
    const speechId = form.get("speechReceipt");
    const speech = getResult(actor, "speech", speechId);
    if (speechId && !speech) return invalid("expired");
    if (needsLanguageReview(input.transcript, input.language, speech?.data.detected) && form.get("languageAcknowledged") !== "yes") {
      return invalid("language");
    }
    if (wav && speech && digest(wav) !== speech.hash) return invalid("unsupported");

    const decision = getDecision(form);
    const target = form.get("clusterTarget");
    const routeRequest = getRouteRequest(form);
    const recurrence = form.get("recurrence");
    if (recurrence && !validId(recurrence)) return invalid("invalid");
    if (!decision || routeRequest === false || (target && !validId(target))) return invalid("invalid");
    const report = createReport(actor, {
      ...input, category, selectedLanguage: preference, title: title || complaintTitle(input.transcript,category),
      originalTranscript: speech?.data.transcript ?? null, detectedLanguage: speech?.data.detected ?? null,
      analysis: entry.analysis,
      analysisState: entry.analysis.summary && (input.language === "en-IN" || entry.analysis.translation) ? "ready" :
        intelligence() && (await experienceFor(actor)).consent.includes("ai") ? "unavailable" : "off",
      nonce, fingerprint, recurrence: validId(recurrence) ? recurrence : undefined,
      selection: { entry, receipt: form.get("triageReceipt"), decision, target: validId(target) ? target : null, request: routeRequest },
      evidence: { location: entry.location, photoId, visionHash: visionDigest(input.transcript, category ?? "") },
      audio: wav ? { data: wav, share } : undefined,
    });
    return respond(report.id, report.replay);
  } catch (error) {
    if (error instanceof MissingPhoto) return invalid("photoRequired");
    if (error instanceof SubmissionConflict) return invalid(error.code, 409);
    return invalid(error instanceof AudioStorageLimit ? "audioLimit" : "storage", 503);
  }
}
