export type Coordinates = { lat: number; lon: number };
export type GpsSample = Coordinates & { accuracy: number };
export type GpsAttempt = { kind: "sample"; sample: GpsSample } | { kind: "denied" | "unavailable" };
export type LocationFields = {
  state: string; district: string; city: string; locality: string; address: string; pin: Coordinates | null;
};
export type LocationRecord = LocationFields & {
  gps: GpsResult; explanation: string;
};
export type GpsResult = {
  status: "consistent" | "mismatch" | "denied" | "unavailable" | "inaccurate" | "manual";
  distance: number | null;
  accuracy: number | null;
};

export const emptyLocation: LocationFields = { state: "", district: "", city: "", locality: "", address: "", pin: null };

export function coordinates(lat: unknown, lon: unknown): Coordinates | null {
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon) ||
      Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

export function metresBetween(a: Coordinates, b: Coordinates) {
  const radians = Math.PI / 180;
  const term = Math.sin((b.lat - a.lat) * radians / 2) ** 2 +
    Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin((b.lon - a.lon) * radians / 2) ** 2;
  return Math.round(12_742_000 * Math.asin(Math.sqrt(Math.min(1, term))));
}

export function compareGps(pin: Coordinates | null, attempt?: GpsAttempt | null): GpsResult {
  if (!attempt || attempt.kind !== "sample") return { status: attempt?.kind ?? "manual", distance: null, accuracy: null };
  const { sample } = attempt;
  const accuracy = Math.ceil(sample.accuracy);
  if (accuracy > 250) return { status: "inaccurate", distance: null, accuracy };
  if (!pin) return { status: "manual", distance: null, accuracy };
  const distance = metresBetween(pin, sample);
  return { status: distance <= 200 + accuracy ? "consistent" : "mismatch", distance, accuracy };
}

export function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function parseLocation(value: unknown): LocationFields | null {
  const row = object(value);
  if (!row) return null;
  const limit = { state: 100, district: 100, city: 80, locality: 120, address: 250 } as const;
  const fields = { ...emptyLocation };
  for (const key of Object.keys(limit) as (keyof typeof limit)[]) {
    const raw = row[key];
    if (typeof raw !== "string" || raw.length > limit[key]) return null;
    fields[key] = raw.trim().normalize("NFC");
  }
  if (row.pin !== null) {
    const pin = object(row.pin);
    fields.pin = coordinates(pin?.lat, pin?.lon);
    if (!fields.pin) return null;
  }
  return fields;
}

export function parseGps(value: unknown): GpsAttempt | null {
  const row = object(value);
  if (!row) return null;
  if (row.kind === "denied" || row.kind === "unavailable") return { kind: row.kind };
  const sample = object(row.sample);
  const point = coordinates(sample?.lat, sample?.lon);
  const accuracy = sample?.accuracy;
  return row.kind === "sample" && point && typeof accuracy === "number" && Number.isFinite(accuracy) && accuracy > 0 && accuracy <= 100_000
    ? { kind: "sample", sample: { ...point, accuracy } } : null;
}

export function readJson(value: unknown): unknown {
  if (typeof value !== "string") return null;
  try { return JSON.parse(value); } catch { return null; }
}
