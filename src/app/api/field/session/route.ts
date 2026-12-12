import { fieldTeam } from "@/lib/domain";
import { redirectTo, sameOriginForm } from "@/lib/http";
import { enterFieldDemo } from "@/lib/session";

export async function POST(request: Request) {
  const input = await sameOriginForm(request);
  if (input.status !== 200) return new Response("Unable to start this session.",{status:input.status});
  const team = fieldTeam(input.form.get("team"));
  if (!team || input.form.get("agree") !== "yes") return redirectTo("/field?error=agree");
  await enterFieldDemo(team,input.secure);
  return redirectTo(`/field?team=${team}#queue`);
}
