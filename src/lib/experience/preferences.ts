import type { LanguageCode } from "@/lib/domain";

export const permissions = ["microphone", "camera", "location", "ai", "geocode", "vision", "browserSpeech"] as const;
export type Permission = (typeof permissions)[number];
export type Preferences = {
  interface: LanguageCode; spoken: LanguageCode; response: LanguageCode | null;
  consent: Permission[]; onboarded: boolean;
};
