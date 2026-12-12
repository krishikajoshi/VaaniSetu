import type { LocationProof } from "@/lib/routing/route";
import { coordinates, metresBetween, object, type Coordinates, type LocationFields } from "./model";

export type PlaceResult = LocationFields & { label: string; receipt: string | null };

export function createGeoapify(key: string, send = fetch) {
  return async (query: string | Coordinates, language: string): Promise<(LocationFields & {
    label: string; proof: LocationProof | null;
  })[]> => {
    const search = typeof query === "string";
    const url = new URL(`https://api.geoapify.com/v1/geocode/${search ? "search" : "reverse"}`);
    url.search = new URLSearchParams({
      ...(search ? { text: query, limit: "5" } : { lat: String(query.lat), lon: String(query.lon), limit: "1" }),
      filter: "countrycode:in", format: "json", lang: language.split("-")[0], apiKey: key,
    }).toString();
    const response = await send(url, { signal: AbortSignal.timeout(6000), redirect: "error", cache: "no-store" });
    if (!response.ok) throw new Error("geocoder unavailable");
    const result = await response.json();
    if (!Array.isArray(result.results)) throw new Error("invalid geocoder response");
    return result.results.slice(0, 5).flatMap((value: unknown) => {
      if (!value || typeof value !== "object") return [];
      const row = value as Record<string, unknown>;
      const pin = coordinates(row.lat, row.lon);
      const field = (name: string, length: number) => typeof row[name] === "string" ? row[name].trim().normalize("NFC").slice(0, length) : "";
      const label = field("formatted", 250);
      if (!pin || row.country_code !== "in" || !label) return [];
      const type = field("result_type", 30);
      const feature = field("name", 150);
      const rank = object(row.rank);
      const confidence = rank?.confidence;
      const precise = ["amenity", "building", "street"].includes(type) &&
        (search ? typeof confidence === "number" && confidence >= 0.75 : metresBetween(pin, query) <= 75);
      return [{
        pin: search ? pin : query, label,
        address: label, state: field("state", 100),
        district: field("district", 100) || (/\bdistrict$/iu.test(field("county",100)) ? field("county",100) : ""),
        city: field("city", 80) || field("town", 80) || field("village", 80) || field("municipality", 80),
        locality: field("suburb", 120) || field("neighbourhood", 120) || field("village", 120) ||
          (type === "suburb" || type === "quarter" || type === "neighbourhood" ? feature : ""),
        proof: precise ? { source: "Geoapify", feature, type } : null,
      }];
    });
  };
}
