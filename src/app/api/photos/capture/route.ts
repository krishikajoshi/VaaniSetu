import { currentActor, experienceFor } from "@/lib/session";
import { privateJson, sameOriginForm } from "@/lib/http";
import { issueCapture } from "@/lib/db/capture";
import { takeAiBudget } from "@/lib/db/intake";

export async function POST(request: Request) {
  const input = await sameOriginForm(request);
  if (input.status !== 200) return privateJson({error:"invalid"},input.status);
  const actor = await currentActor("citizen");
  if (!actor) return privateJson({error:"session"},401);
  if (!(await experienceFor(actor)).consent.includes("camera") || input.form.get("demoConsent") !== "agreed")
    return privateJson({error:"consent"},403);
  if (!takeAiBudget(actor,1,"camera")) return privateJson({error:"limited"},429);
  return privateJson({challenge:issueCapture(actor)});
}
