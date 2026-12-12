import { storedPreferences } from "@/lib/db/preferences";
import type { Preferences } from "@/lib/experience/preferences";
import { cookies } from "next/headers";
import { languageCode, preferenceCookie } from "@/lib/intake/details";
import type { FieldTeam, Role } from "@/lib/domain";
import { createDemoSession, getActor, getFieldActor, sessionMaxAge, type Actor } from "@/lib/db/repository";

const cookieName = (role: Role) => `vaanisetu_demo_${role}`;

export async function currentActor(role: Role) {
  const token = (await cookies()).get(cookieName(role))?.value;
  return token ? getActor(token, role) : undefined;
}

export async function enterDemo(role: Role, secure: boolean) {
  if (await currentActor(role)) return;

  (await cookies()).set(cookieName(role), createDemoSession(role), {
    httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: sessionMaxAge,
  });
}

const fieldCookie = (team: FieldTeam) => `vaanisetu_team_${team}`;

export async function currentFieldActor(team: FieldTeam) {
  const token = (await cookies()).get(fieldCookie(team))?.value;
  return token ? getFieldActor(token, team) : undefined;
}

export async function enterFieldDemo(team: FieldTeam, secure: boolean) {
  if (await currentFieldActor(team)) return;
  (await cookies()).set(fieldCookie(team), createDemoSession("citizen", team), {
    httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: sessionMaxAge,
  });
}

export async function experienceFor(actor: Actor): Promise<Preferences> {
  const saved = storedPreferences(actor);
  if (saved) return saved;
  const language = actor.role === "citizen" && !("team" in actor)
    ? languageCode((await cookies()).get(preferenceCookie)?.value) ?? actor.preferredLanguage ?? "en-IN" : "en-IN";
  return { interface: language, spoken: actor.preferredLanguage ?? language, response: null, consent: [], onboarded: false };
}

export async function currentPreference(actor: Actor) {
  const prefs = await experienceFor(actor);
  return prefs.response ?? prefs.spoken;
}
