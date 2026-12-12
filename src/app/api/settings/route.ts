import { addDeviceConsent, savePreferences } from "@/lib/db/preferences";
import { fieldTeam, isRole } from "@/lib/domain";
import { permissions } from "@/lib/experience/preferences";
import { privateJson, sameOriginForm } from "@/lib/http";
import { languageCode } from "@/lib/intake/details";
import { currentActor, currentFieldActor, experienceFor } from "@/lib/session";

export async function POST(request: Request) {
  const input = await sameOriginForm(request);
  if (input.status !== 200) return privateJson({ error: "invalid" }, input.status);
  const role = input.form.get("role");
  const team = fieldTeam(role);
  if (!team && !isRole(role)) return privateJson({ error: "invalid" }, 422);
  const actor = team ? await currentFieldActor(team) : isRole(role) ? await currentActor(role) : null;
  if (!actor) return privateJson({ error: "session" }, 401);
  if (input.form.get("action") === "device") {
    const device = input.form.get("device");
    if (device !== "microphone" && !(device === "camera" && (role === "citizen" || team)) &&
      !(device === "location" && role === "citizen")) {
      return privateJson({ error: "invalid" }, 422);
    }
    addDeviceConsent(actor, device, await experienceFor(actor));
    return privateJson({ saved: true });
  }
  const ui = languageCode(input.form.get("interface"));
  const spoken = languageCode(input.form.get("spoken"));
  const value = input.form.get("response");
  const response = languageCode(value);
  if (!ui || !spoken || (value && !response)) return privateJson({ error: "invalid" }, 422);
  const consent = permissions.filter((key) => (!team || key === "ai") && input.form.getAll("consent").includes(key));
  if (team) {
    const existing = await experienceFor(actor);
    consent.push(...existing.consent.filter((key) => key === "camera" || key === "microphone"));
  }
  savePreferences(actor, { interface: ui, spoken, response: response ?? null, consent, onboarded: true });
  return privateJson({ saved: true });
}
