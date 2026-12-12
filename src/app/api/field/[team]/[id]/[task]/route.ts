import { intelligence, ProviderError } from "@/lib/ai/sarvam";
import { consumeCapture, evaluationUploads, issueCapture } from "@/lib/db/capture";
import { fieldAssignment, fieldCitizenPhoto, fieldPhoto, inspectionOutcomes, storeFieldPhoto, updateField, type FieldInput } from "@/lib/db/field";
import { takeAiBudget } from "@/lib/db/intake";
import { validId } from "@/lib/db/phase3";
import { fieldTeam } from "@/lib/domain";
import { privateJson, redirectTo, sameOriginForm, sameOriginIntake } from "@/lib/http";
import { languageCode } from "@/lib/intake/details";
import { readWav } from "@/lib/intake/request-audio";
import { maxAudioBytes } from "@/lib/intake/wav";
import { currentActor, currentFieldActor, experienceFor } from "@/lib/session";
import { inspectImage, InvalidPhoto } from "@/lib/verify/image";
import { maxPhotoBytes } from "@/lib/verify/model";

type Params = { params: Promise<{team:string;id:string;task:string}> };
let decodes = 0;

export async function GET(request: Request, {params}: Params) {
  const {id, task, team: value} = await params;
  if (!validId(id)) return privateJson({error:"missing"},404);
  const team = fieldTeam(value);
  const actor = team ? await currentFieldActor(team) : undefined;
  const officer = value === "officer" ? await currentActor("officer") : undefined;
  const photo = new URL(request.url).searchParams.get("photo");
  const bytes = task === "photo" ? fieldPhoto(id,officer,actor) :
    task === "citizen-photo" && actor && validId(photo) ? fieldCitizenPhoto(actor,id,photo) : undefined;
  return bytes ? new Response(bytes, {headers:{"Content-Type":"image/jpeg","X-Content-Type-Options":"nosniff",
    "Cross-Origin-Resource-Policy":"same-origin","Cache-Control":"private, no-store"}}) : privateJson({error:"missing"},404);
}

export async function POST(request: Request, {params}: Params) {
  const {id, task, team: value} = await params;
  const team = fieldTeam(value);
  const actor = team ? await currentFieldActor(team) : undefined;
  if (!actor || !validId(id)) return privateJson({error:"missing"},404);
  const row = fieldAssignment(actor,id);
  if (!row) return privateJson({error:"missing"},404);

  if (task === "update") {
    const parsed = await sameOriginForm(request);
    if (parsed.status !== 200) return privateJson({error:"invalid"},parsed.status);
    const {form} = parsed;
    const action = (["accept","start","progress","submit"] as const).find((item) => item === form.get("action"));
    const body = (form.get("body") ?? "").trim().normalize("NFC");
    const photo = form.get("photo");
    const language = languageCode(form.get("language"));
    const outcome = actor.team === "resolution" ? "completed" : inspectionOutcomes.find((item)=>item === form.get("outcome")) ?? null;
    const nonce = form.get("nonce");
    if (!action || form.get("confirmed") !== "yes" || body.length > 1000 || (photo && !validId(photo)) ||
      ((action === "progress" || action === "submit") && (!body || !language)) || (action === "progress" && !validId(nonce)))
      return privateJson({error:"invalid"},422);
    try {
      const prefs = await experienceFor(actor);
      const input: FieldInput = {action,body,photo:photo || null,language:language ?? prefs.spoken,outcome,sharePhoto:form.get("shareCompletionPhoto") === "yes",
        consent:prefs.consent.includes("ai") && form.get("translateConsent") === "yes",nonce};
      const result = updateField(actor,id,input);
      if (request.headers.get("accept") === "application/json") return result === "updated"
        ? privateJson({saved:true}) : privateJson({error:result},result === "missing" ? 404 : 409);
      return redirectTo(`/field?team=${actor.team}&id=${id}&${result === "updated" ? "saved=1" : "error="+result}#assignment`);
    } catch {
      return privateJson({error:"storage"},503);
    }
  }

  if (row.status !== "in_progress" || row.acceptedBy !== actor.id) return privateJson({error:"transition"},409);
  const prefs = await experienceFor(actor);
  if (task === "capture") {
    const parsed = await sameOriginForm(request);
    if (parsed.status !== 200) return privateJson({error:"invalid"},parsed.status);
    if (parsed.form.get("demoConsent") !== "agreed" || !prefs.consent.includes("camera")) return privateJson({error:"consent"},403);
    if (!takeAiBudget(actor,1,"camera")) return privateJson({error:"limited"},429);
    return privateJson({challenge:issueCapture(actor)});
  }

  if (task === "speech") {
    const parsed = await sameOriginIntake(request,maxAudioBytes);
    if (parsed.status !== 200) return privateJson({error:"invalid"},parsed.status);
    const {form} = parsed;
    if (!prefs.consent.includes("ai") || form.get("micConsent") !== "yes" || form.get("externalConsent") !== "yes" ||
      form.get("demoConsent") !== "agreed") return privateJson({error:"consent"},403);
    const provider = intelligence();
    if (!provider) return privateJson({error:"notConfigured"},503);
    const audio = await readWav(form.get("audio"));
    if (!audio) return privateJson({error:"unsupported"},415);
    if (!takeAiBudget(actor,1,"tracking")) return privateJson({error:"limited"},429);
    try { return privateJson(await provider.transcribe(audio)); }
    catch (error) { return privateJson({error:error instanceof ProviderError ? error.code : "unavailable"},502); }
  }

  if (task !== "photo") return privateJson({error:"missing"},404);
  if (decodes >= 2) return privateJson({error:"limited"},429);
  decodes++;
  try {
    const parsed = await sameOriginIntake(request,maxPhotoBytes);
    if (parsed.status !== 200) return privateJson({error:"invalid"},parsed.status);
    const {form} = parsed;
    const file = form.get("photo");
    if (!(file instanceof File) || !file.size || file.size > maxPhotoBytes || form.get("photoConsent") !== "yes")
      return privateJson({error:"photoInvalid"},422);
    const source = form.get("source");
    if (source === "camera") {
      const challenge = form.get("challenge");
      const age = Date.now() - Number(form.get("capturedAt"));
      if (age < -3000 || age > 60_000 || !Number.isFinite(age) || !prefs.consent.includes("camera") ||
        !validId(challenge) || !consumeCapture(actor,challenge)) return privateJson({error:"photoInvalid"},403);
    } else if (source !== "evaluation" || !evaluationUploads()) return privateJson({error:"photoInvalid"},403);
    if (!takeAiBudget(actor,1,"uploads")) return privateJson({error:"limited"},429);
    const image = await inspectImage(Buffer.from(await file.arrayBuffer()),file.type);
    const photo = storeFieldPhoto(actor,id,image.bytes,source);
    return photo ? privateJson({photo},201) : privateJson({error:"photoStorage"},503);
  } catch (error) {
    return privateJson({error:error instanceof InvalidPhoto ? "photoInvalid" : "storage"},error instanceof InvalidPhoto ? 422 : 503);
  } finally { decodes--; }
}
