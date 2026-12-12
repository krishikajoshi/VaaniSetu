import { formatIndiaDate } from "./date";
export const languages = [
  { code: "en-IN", name: "English", native: "English" },
  { code: "hi-IN", name: "Hindi", native: "हिन्दी" },
  { code: "te-IN", name: "Telugu", native: "తెలుగు" },
  { code: "kn-IN", name: "Kannada", native: "ಕನ್ನಡ" },
  { code: "ta-IN", name: "Tamil", native: "தமிழ்" },
  { code: "gu-IN", name: "Gujarati", native: "ગુજરાતી" },
  { code: "mr-IN", name: "Marathi", native: "मराठी" },
] as const;

export const categories = [
  "Roads", "Water supply", "Sanitation", "Drainage", "Electricity",
  "Streetlights", "Public infrastructure", "Public transport", "Metro",
] as const;

export const focusCities = [
  "Bengaluru", "Hyderabad", "Mumbai", "Delhi", "Chennai", "Gandhinagar",
] as const;

export const statusLabels = {
  received: "Received",
  reviewing: "In review",
  resolved: "Resolved (demo)",
} as const;

export type Role = "citizen" | "officer";
export const fieldTeams = ["field_verification", "resolution"] as const;
export type FieldTeam = (typeof fieldTeams)[number];
export type WorkspaceRole = Role | FieldTeam;
export function fieldTeam(value: unknown) {
  return fieldTeams.find((team) => team === value);
}
export type Status = keyof typeof statusLabels;
export type LanguageCode = (typeof languages)[number]["code"];
export type Category = (typeof categories)[number];
export type Review = "manual_review" | "mapped";

export const maxTranscript = 1800;
export const maxOfficerMessage = 1000;

export function isRole(value: string | null): value is Role {
  return value === "citizen" || value === "officer";
}

export function isStatus(value: string | null): value is Status {
  return value !== null && Object.hasOwn(statusLabels, value);
}

export function languageName(code: string) {
  return languages.find((language) => language.code === code)?.name ?? code;
}

export function formatDate(value: string) {
  return formatIndiaDate(value, "en-IN", true);
}
