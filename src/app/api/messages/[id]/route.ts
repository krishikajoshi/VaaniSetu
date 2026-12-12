import { requestRendering } from "@/lib/db/messaging";
import { validId } from "@/lib/db/phase3";
import { privateJson, sameOriginForm } from "@/lib/http";
import { languageCode } from "@/lib/intake/details";
import { currentActor, currentPreference } from "@/lib/session";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await currentActor("citizen");
  if (!actor || !validId(id)) return privateJson({ error: "missing" }, 404);
  const result = await sameOriginForm(request);
  if (result.status !== 200) return privateJson({ error: "invalid" }, result.status);
  const action = result.form.get("action");
  const language = languageCode(result.form.get("language"));
  if ((action !== "translate" && action !== "audio" && action !== "auto") || !language || language !== await currentPreference(actor)) {
    return privateJson({ error: "invalid" }, 422);
  }
  try {
    const message = await requestRendering(actor, id, language, action);
    return message ? privateJson({ message }) : privateJson({ error: "missing" }, 404);
  } catch {
    return privateJson({ error: "storage" }, 503);
  }
}
