import { readMessageAudio } from "@/lib/db/messaging";
import { validId } from "@/lib/db/phase3";
import { audioResponse, privateJson } from "@/lib/http";
import { languageCode } from "@/lib/intake/details";
import { currentActor, currentPreference, experienceFor } from "@/lib/session";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await currentActor("citizen");
  const language = languageCode(new URL(request.url).searchParams.get("language"));
  if (!actor || !validId(id) || !language || language !== await currentPreference(actor)) return privateJson({ error: "missing" }, 404);
  if (!(await experienceFor(actor)).consent.includes("ai")) return privateJson({error:"missing"},404);
  const bytes = readMessageAudio(actor, id, language);
  return bytes ? audioResponse(bytes, "audio/mpeg", request.headers.get("range")) : privateJson({ error: "missing" }, 404);
}
