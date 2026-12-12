import { randomUUID } from "node:crypto";
import { sendMessage } from "@/lib/db/messaging";
import { validId } from "@/lib/db/phase3";
import { database } from "@/lib/db/sqlite";
import { maxOfficerMessage } from "@/lib/domain";
import { redirectTo, sameOriginForm } from "@/lib/http";
import { hasIssue } from "@/lib/intake/details";
import { currentActor } from "@/lib/session";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const result = await sameOriginForm(request);
  if (result.status !== 200) return new Response("Unable to accept this form.", { status: result.status });
  const actor = await currentActor("officer");
  if (!actor) return redirectTo("/demo?role=officer");
  const { id } = await params;
  if (!validId(id)) return redirectTo("/officer?error=missing#queue");
  try {
    const current = database().prepare("SELECT i.status FROM reports r JOIN incidents i ON i.id = r.incident_id WHERE r.id = ?").get(id);
    if (!current) return redirectTo("/officer?error=missing#queue");
    const { form } = result;
    if ((form.has("status") && form.get("status") !== current.status) || form.has("estimate"))
      return redirectTo("/officer?error=transition#queue");
    const body = form.get("message")?.trim().normalize("NFC") ?? "";
    if (!(form.get("confirmed") === "yes" && hasIssue(body) && body.length <= maxOfficerMessage))
      return redirectTo("/officer?error=invalid#queue");

    const nonce = form.get("nonce");
    const outcome = sendMessage(actor, { target: id, scope: "private", language: "en-IN", body, consent: false,
      nonce: validId(nonce) ? nonce : randomUUID() });
    return "error" in outcome ? redirectTo(`/officer?error=${outcome.error}#queue`) : redirectTo(`/officer?saved=1#report-${id}`);
  } catch {
    return redirectTo("/officer?error=storage#queue");
  }
}
