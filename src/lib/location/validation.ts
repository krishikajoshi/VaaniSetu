import { hasPlace } from "@/lib/intake/details";
import type { LocationFields } from "./model";

export const requiredLocationFields = ["address", "locality", "city", "state"] as const;
export type RequiredLocationField = (typeof requiredLocationFields)[number];

export function missingLocationFields(place: LocationFields, precise = false) {
  return requiredLocationFields.filter((key) => (key !== "locality" || !precise || !place.pin) && !hasPlace(place[key], key === "city" ? 80 : undefined));
}
