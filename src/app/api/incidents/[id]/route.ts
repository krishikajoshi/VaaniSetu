import { assignIncident, decideLink } from "@/lib/db/incidents";
import { validId } from "@/lib/db/phase3";
import { redirectTo, sameOriginForm } from "@/lib/http";
import { currentActor } from "@/lib/session";
import { database } from "@/lib/db/sqlite";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const result = await sameOriginForm(request);
  if (result.status !== 200) return new Response("Unable to accept this form.", { status: result.status });
  const actor = await currentActor("officer");
  if (!actor) return redirectTo("/demo?role=officer");
  const { id } = await params;
  const { form } = result;
  const action = form.get("action");
  const reason = form.get("reason")?.trim() ?? "";
  if (!validId(id) || !reason || reason.length > 500 || form.get("reviewed") !== "yes") {
    return redirectTo("/officer?error=reason#queue");
  }
  try {
    const outcome = action === "route" ? assignIncident(actor, id, form.get("choice") ?? "", reason,
      form.get("owner")?.trim(), form.get("source")?.trim()) :
      action === "confirm" || action === "reject" || action === "separate" ? decideLink(actor, id, action, reason) : "invalid";
    const incident = action === "route" ? id : database().prepare("SELECT incident_id AS id FROM reports WHERE id = ?").get(id)?.id;
    const selection = typeof incident === "string" ? `&incident=${incident}${action === "route" ? "&section=Routing" : ""}#incident-${incident}` : "#queue";
    return outcome === "updated" ? redirectTo(`/officer?saved=1${selection}`)
      : redirectTo(`/officer?error=${outcome}${selection}`);
  } catch {
    return redirectTo("/officer?error=storage#queue");
  }
}
