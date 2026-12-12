import { database } from "@/lib/db/sqlite";
import { coordinates, object, readJson } from "@/lib/location/model";
import { evidenceDecision } from "@/lib/verify/policy";
import { photoFindings, getPhoto, readStaged, recordVision, removePhoto, validId, visionDigest } from "@/lib/db/phase3";
import { takeAiBudget } from "@/lib/db/intake";
import { categories, maxTranscript } from "@/lib/domain";
import { privateJson, redirectTo, sameOriginForm } from "@/lib/http";
import { currentActor, experienceFor } from "@/lib/session";
import { visionProvider } from "@/lib/verify/vision";
import { requestTimings } from "@/lib/ai/timing";

type Context = { params: Promise<{ id: string }> };
const missing = () => privateJson({ error: "photoRequired" }, 404);
const assessing = new Map<string, Promise<ReturnType<typeof recordVision>>>();

export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  const actor = new URL(request.url).searchParams.get("view") === "officer"
    ? await currentActor("officer") : await currentActor("citizen");
  if (!actor || !validId(id)) return missing();
  const bytes = getPhoto(actor, id);
  if (!bytes) return missing();
  return new Response(bytes, { headers: {
    "Content-Type": "image/jpeg", "Cache-Control": "private, no-store",
    "Cross-Origin-Resource-Policy": "same-origin", "X-Content-Type-Options": "nosniff",
  } });
}

export async function POST(request: Request, { params }: Context) {
  const actor = await currentActor("citizen");
  const { id } = await params;
  if (!actor || !validId(id)) return missing();
  const result = await sameOriginForm(request);
  if (result.status !== 200) return privateJson({ error: "invalid" }, result.status);
  const { form } = result;
  if (form.get("action") === "remove") {
    if (!removePhoto(actor, id)) return missing();
    return request.headers.get("accept") === "application/json" ? privateJson({ removed: true }) : redirectTo("/citizen?view=tracking#my-reports");
  }

  const text = form.get("description")?.trim() ?? "";
  const category = categories.find(item => item === form.get("category")) ?? "";
  if (!text || text.length > maxTranscript) return privateJson({ error: "invalid" }, 422);
  const staged = readStaged(actor, id);
  if (!staged) return missing();
  const hash = visionDigest(text, category);
  if (form.get("action") === "inspect") {
    const value = object(readJson(form.get("pin")));
    const pin = coordinates(value?.lat, value?.lon);
    const findings = photoFindings(database(), staged, {state:"",district:"",city:"",locality:"",address:"",pin,explanation:"",
      gps:{status:"manual",distance:null,accuracy:null}}, hash);
    return privateJson({decision:evidenceDecision(category || null, findings, text)});
  }
  const prefs = await experienceFor(actor);
  if (form.get("action") !== "assess" || form.get("consent") !== "yes" ||
    (prefs.onboarded && (form.get("demoConsent") !== "agreed" || !prefs.consent.includes("vision"))))
    return privateJson({error:"consent"},403);
  const provider = visionProvider();
  if (!provider) return privateJson({ error: "visionOff" }, 503);
  if (staged.assessment && staged.assessment_hash === hash) {
    return privateJson({ photo: JSON.parse(staged.metadata), assessment: JSON.parse(staged.assessment) });
  }
  const key = JSON.stringify([actor.id,id,hash]);
  const existing = assessing.get(key);
  const timing = requestTimings();
  if (!existing && !takeAiBudget(actor, 1, "vision")) return privateJson({ error: "limited" }, 429);
  try {
    const bytes = getPhoto(actor, id);
    if (!bytes) return missing();
    const pending = existing ?? timing.measure("vision", async () => {
      try {
        const assessment = await provider.assess(bytes, text, category);
        return recordVision(actor, id, "assessed", assessment, hash);
      } catch (error) {
        recordVision(actor, id, "unavailable", null, hash);
        throw error;
      } finally { assessing.delete(key); }
    });
    if (!existing) assessing.set(key,pending);
    const saved = await pending;
    return saved ? timing.response(privateJson(saved)) : missing();
  } catch {
    return privateJson({ error: "visionOff" }, 502);
  }
}
