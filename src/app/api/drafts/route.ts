import { deleteDraft, readDraft, writeDraft } from "@/lib/db/phase3";
import { privateJson, sameOriginForm } from "@/lib/http";
import { languageCode, maxTitle } from "@/lib/intake/details";
import { categories, maxTranscript } from "@/lib/domain";
import { parseLocation, readJson } from "@/lib/location/model";
import { currentActor } from "@/lib/session";

export async function GET() {
  const actor = await currentActor("citizen");
  return actor ? privateJson({ draft: readDraft(actor) }) : privateJson({ error: "session" }, 401);
}

export async function POST(request: Request) {
  const actor = await currentActor("citizen");
  if (!actor) return privateJson({ error: "session" }, 401);
  const checked = await sameOriginForm(request);
  if (checked.status !== 200) return privateJson({ error: "invalid" }, checked.status);
  const { form } = checked;
  if (form.get("action") === "delete") {
    deleteDraft(actor);
    return privateJson({ saved: false });
  }
  const text = form.get("transcript")?.trim() ?? "";
  const title = form.get("title")?.trim() ?? "";
  const explanation = form.get("explanation")?.trim() ?? "";
  const language = languageCode(form.get("language"));
  const place = parseLocation(readJson(form.get("place")));
  if (!language || !place || text.length > maxTranscript || title.length > maxTitle || explanation.length > 500 ||
      form.get("demoConsent") !== "agreed") return privateJson({ error: "invalid" }, 422);
  const category = categories.find(key => key === form.get("category")) ?? "";
  writeDraft(actor, { text, title, language, place, category, explanation }, form.get("photoId"));
  return privateJson({ saved: true });
}
