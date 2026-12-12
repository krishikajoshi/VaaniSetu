import { requestTimings } from "@/lib/ai/timing";
import { promptText } from "@/lib/experience/prompt";
import { intelligence, ProviderError } from "@/lib/ai/sarvam";
import { analysisDigest, digest, findResult, saveResult, takeAiBudget } from "@/lib/db/intake";
import { privateJson, sameOriginIntake } from "@/lib/http";
import { groundAnalysis, hasIssue, languageCode, localAnalysis, normalizeInput, prompts } from "@/lib/intake/details";
import { readWav } from "@/lib/intake/request-audio";
import { maxAudioBytes } from "@/lib/intake/wav";
import { currentActor, experienceFor } from "@/lib/session";

const promptsAudio = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

export async function POST(request: Request, { params }: { params: Promise<{ task: string }> }) {
  const timing = requestTimings();
  const { task } = await params;
  if (!["transcribe", "analyze", "speak"].includes(task)) return privateJson({ error: "invalid" }, 404);
  try {
    const actor = await currentActor("citizen");
    if (!actor) return privateJson({ error: "session" }, 401);
    const result = await sameOriginIntake(request, task === "transcribe" ? maxAudioBytes : 0);
    if (result.status !== 200) return privateJson({ error: [413, 415].includes(result.status) ? "unsupported" : "invalid" }, result.status);
    const { form } = result;
    if (form.get("externalConsent") !== "yes" || form.get("demoConsent") !== "agreed") return privateJson({ error: "consent" }, 403);
    const prefs = await experienceFor(actor);
    if (prefs.onboarded && !prefs.consent.includes("ai"))
      return privateJson({error:"consent"},403);
    const language = languageCode(form.get("language"));
    if (!language) return privateJson({ error: "invalid" }, 400);
    const provider = intelligence();
    if (!provider) return privateJson({ error: "notConfigured" }, 503);

    if (task === "transcribe") {
      if (form.get("micConsent") !== "yes") return privateJson({ error: "consent" }, 403);
      const purpose = form.get("purpose");
      if (purpose === "greeting" || purpose === "addressClarify" || ["locationRequired", "confirmPlace", "photo", "categoryClarify", "filed"].includes(String(purpose)) || !prompts.some((value) => value === purpose)) {
        return privateJson({ error: "invalid" }, 400);
      }
      const wav = await readWav(form.get("audio"));
      if (!wav) return privateJson({ error: "unsupported" }, 415);
      const speechHash = digest(wav);
      const existing = findResult(actor, "speech", speechHash);
      if (existing) return privateJson({ ...existing.data, receipt: purpose === "describe" || purpose === "clarify" ? existing.id : null });
      if (!takeAiBudget(actor, 1)) return privateJson({ error: "limited" }, 429);

      const speech = await timing.measure("transcription", () => provider.transcribe(wav));
      if (!hasIssue(speech.transcript) && purpose !== "confirm" && purpose !== "duplicate" && purpose !== "city" && purpose !== "location") {
        return privateJson({ error: "unclear" }, 422);
      }
      const receipt = purpose === "describe" || purpose === "clarify" ? saveResult(actor, "speech", speech, speechHash) : null;
      return timing.response(privateJson({ ...speech, receipt }));
    }

    if (task === "analyze") {
      const input = normalizeInput(form);
      if (!input) return privateJson({ error: "invalid" }, 400);
      const fingerprint = analysisDigest(input);
      const existing = findResult(actor, "analysis", fingerprint);
      if (existing) {
        const analysis = groundAnalysis(input, existing.data);
        const receipt = analysis.category === existing.data.category && analysis.needsClarification === existing.data.needsClarification
          ? existing.id : saveResult(actor, "analysis", analysis, fingerprint);
        return privateJson({ analysis, receipt });
      }
      if (!takeAiBudget(actor, input.language === "en-IN" ? 1 : 2)) return privateJson({ error: "limited" }, 429);

      const [structured, translated] = await Promise.allSettled([
        timing.measure("analysis", () => provider.analyze(input)),
        input.language === "en-IN" ? Promise.resolve(null) : timing.measure("translation", () => provider.translate(input.transcript, input.language, "en-IN")),
      ]);
      if (structured.status === "rejected" && (translated.status === "rejected" || translated.value === null)) throw structured.reason;

      const analysis = groundAnalysis(input, {
        ...(structured.status === "fulfilled" ? structured.value : localAnalysis(input)),
        source: structured.status === "fulfilled" ? "sarvam" : "local",
        translation: translated.status === "fulfilled" ? translated.value : null,
        translationUnavailable: translated.status === "rejected",
      });
      const receipt = saveResult(actor, "analysis", analysis, fingerprint);
      return timing.response(privateJson({ analysis, receipt }));
    }

    const prompt = prompts.find((value) => value === form.get("prompt"));
    if (!prompt) return privateJson({ error: "invalid" }, 400);
    const key = `${language}:${prompt}`;
    let pending = promptsAudio.get(key);
    if (!pending) {
      if (!takeAiBudget(actor,1,"prompts")) return privateJson({error:"limited"},429);
      if (promptsAudio.size >= 128) promptsAudio.delete(promptsAudio.keys().next().value!);
      pending = provider.synthesize(promptText(language,prompt),language);
      promptsAudio.set(key,pending);
      void pending.catch(() => { if (promptsAudio.get(key) === pending) promptsAudio.delete(key); });
    }
    const audio = await timing.measure("prompt", () => pending);
    return timing.response(new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } }));
  } catch (error) {
    if (error instanceof ProviderError) {
      return privateJson({ error: error.code }, error.code === "limited" ? 429 : error.code === "unsupported" ? 415 : error.code === "unclear" ? 422 : 502);
    }
    return privateJson({ error: "unavailable" }, 500);
  }
}
