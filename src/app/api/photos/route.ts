import { consumeCapture, evaluationUploads } from "@/lib/db/capture";
import { parseGps, readJson } from "@/lib/location/model";
import { PhotoStorageLimit, stagePhoto, validId } from "@/lib/db/phase3";
import { takeAiBudget } from "@/lib/db/intake";
import { privateJson, sameOriginIntake } from "@/lib/http";
import { currentActor, experienceFor } from "@/lib/session";
import { inspectImage, InvalidPhoto } from "@/lib/verify/image";
import { maxPhotoBytes, type PhotoPreview } from "@/lib/verify/model";
import { visionProvider } from "@/lib/verify/vision";

let decodes = 0;
export async function POST(request: Request) {
  const actor = await currentActor("citizen");
  if (!actor) return privateJson({ error: "session" }, 401);
  if (decodes >= 2) return privateJson({ error: "limited" }, 429);
  decodes++;
  try {
    const result = await sameOriginIntake(request, maxPhotoBytes);
    if (result.status !== 200) return privateJson({ error: "photoInvalid" }, result.status);
    const file = result.form.get("photo");
    if (!(file instanceof File) || file.size > maxPhotoBytes || result.form.get("photoConsent") !== "yes") {
      return privateJson({ error: "photoInvalid" }, 422);
    }
    if (!takeAiBudget(actor, 1, "uploads")) return privateJson({ error: "limited" }, 429);
    const challenge = result.form.get("challenge");
    const fromCamera = result.form.get("source") === "camera";
    const prefs = await experienceFor(actor);
    if (fromCamera ? !prefs.consent.includes("camera") || !validId(challenge) || !consumeCapture(actor,challenge) : !evaluationUploads()) {
      return privateJson({ error: "photoInvalid" }, 403);
    }
    const checked = await inspectImage(Buffer.from(await file.arrayBuffer()), file.type);
    const provenance: Partial<PhotoPreview> = { source: fromCamera ? "camera" : "evaluation" };
    if (fromCamera) {
      const time = Date.now();
      const captured = Number(result.form.get("capturedAt"));
      if (!captured || captured > time + 3_000 || time - captured > 60_000) return privateJson({error:"photoInvalid"},422);
      provenance.capturedAt = new Date(captured).toISOString();
      const gps = prefs.consent.includes("location") ? parseGps(readJson(result.form.get("captureGps"))) : null;
      provenance.captureLocation = gps?.kind ?? "unavailable";
      checked.geo = null;
      if (gps?.kind === "sample") {
        provenance.accuracy = Math.ceil(gps.sample.accuracy);
        if (gps.sample.accuracy > 150) provenance.captureLocation = "inaccurate";
        else checked.geo = {lat:gps.sample.lat,lon:gps.sample.lon};
      }
    }
    return privateJson({ photo: stagePhoto(actor, checked, visionProvider() ? "pending" : "not_configured", provenance, {
      field: result.form.get("handlingConsent") === "yes" || result.form.get("fieldShare") === "yes",
      cluster: result.form.get("clusterShare") === "yes",
      compare: result.form.get("clusterCompare") === "yes" && prefs.consent.includes("vision"),
    }) }, 201);
  } catch (error) {
    if (error instanceof InvalidPhoto) return privateJson({ error: "photoInvalid" }, 422);
    if (error instanceof PhotoStorageLimit) return privateJson({ error: "photoStorage" }, 503);
    return privateJson({ error: "storage" }, 500);
  } finally {
    decodes--;
  }
}
