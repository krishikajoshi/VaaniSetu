import type { Preferences } from "@/lib/experience/preferences";
import type { Actor } from "./repository";
import { database, transaction } from "./sqlite";
import type { DevicePermission } from "@/lib/experience/device";

export function storedPreferences(actor: Actor) {
  const row = database().prepare(`SELECT interface_language AS interface, spoken_language AS spoken,
    response_language AS response, consent FROM experience_preferences WHERE user_id = ?`).get(actor.id) as
    (Omit<Preferences, "consent" | "onboarded"> & { consent: string }) | undefined;
  return row ? { ...row, consent: JSON.parse(row.consent) as Preferences["consent"], onboarded: true } : null;
}

export function savePreferences(actor: Actor, prefs: Preferences) {
  database().prepare(`INSERT INTO experience_preferences VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET interface_language=excluded.interface_language,
    spoken_language=excluded.spoken_language, response_language=excluded.response_language, consent=excluded.consent`)
    .run(actor.id, prefs.interface, prefs.spoken, prefs.response, JSON.stringify(prefs.consent));
}

export function addDeviceConsent(actor: Actor, device: DevicePermission, defaults: Preferences) {
  transaction(database(), () => {
    const current = storedPreferences(actor) ?? defaults;
    if (!current.consent.includes(device)) savePreferences(actor, {
      ...current, consent: [...current.consent, device], onboarded: true,
    });
  });
}
