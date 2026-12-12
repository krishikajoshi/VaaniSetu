import "./source-imports.mjs";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const { matchPolicy, rankIncident } = await import("../src/lib/cluster/match.ts");
const { proposeRoute } = await import("../src/lib/routing/route.ts");

export const evaluation = JSON.parse(await readFile(new URL("./fixtures/phase4-cases.json", import.meta.url), "utf8"));
export const evaluatedAt = Date.parse("2026-11-28T12:00:00Z");

const location = {
  city: "Hyderabad", state: "Telangana", district: "Hyderabad", locality: "Ameerpet",
  address: "Sapphire Library Gate 7, Camellia Street", pin: { lat: 17.4371, lon: 78.4482 },
};
const example = {
  category: "Water supply", place: location, language: "en-IN",
  transcript: "Water is leaking from pipe 12 outside Sapphire Library Gate 7 on Camellia Street.",
  translation: null, photoHash: "demo-photo-a",
};
const telugu = { language: "te-IN", transcript: "కామెలియా వీధిలో సఫైర్ లైబ్రరీ గేటు 7 బయట పైపు 12 నుంచి నీరు కారుతోంది.",
  translation: "Water is leaking from pipe 12 outside Sapphire Library gate 7 on Camellia Street." };
const hindi = { language: "hi-IN", transcript: "कैमेलिया स्ट्रीट में सफायर लाइब्रेरी के गेट 7 के बाहर पाइप 12 से पानी रिस रहा है।",
  translation: "Pipe 12 is leaking water by gate 7 of Sapphire Library on Camellia Street." };
const ambiguous = { ...location, address: "Near the public school" };
const drafts = {
  english: example,
  telugu: { ...example, ...telugu },
  hindi: { ...example, ...hindi },
  "other-pipe": { ...example, transcript: example.transcript.replace("pipe 12", "pipe 41") },
  "other-street": { ...example, place: { ...location, address: "Jasmine Clinic on Neroli Lane" } },
  "dirty-water": { ...example, transcript: "There is muddy water in pipe 12 outside Sapphire Library Gate 7 on Camellia Street." },
  "other-city": { ...example, place: { ...location, city: "Bengaluru", state: "Karnataka" } },
  far: { ...example, place: { ...location, pin: { lat: 17.4521, lon: 78.4482 } } },
  drain: { ...example, category: "Drainage" },
  resolved: example,
  old: example,
  ambiguous: { ...example, place: ambiguous, transcript: "Water is leaking near the public school." },
  "no-pin": { ...example, place: { ...location, pin: null } },
  "gps-mismatch": { ...example, locationUncertain: true },
  "no-translation": { ...example, ...telugu, translation: null },
  "reused-photo": { ...example, transcript: "No water from the taps at Sapphire Library on Camellia Street." },
  unmarked: { ...example, transcript: "Water is leaking from a pipe outside Sapphire Library.", photoHash: null },
};

export function matchFixture(incoming, existing) {
  const previous = {
    ...drafts[existing], id: existing, reportId: existing, ticket: "VS-SYNTHETIC", reportedAt: "2026-11-27T12:00:00Z",
    activeAt: existing === "old" ? "2026-08-01T12:00:00Z" : "2026-11-27T12:00:00Z",
    status: existing === "resolved" ? "resolved" : "reviewing", reportCount: 2, estimatedResolution: null,
  };
  return rankIncident(drafts[incoming], previous, matchPolicy({}), evaluatedAt);
}

const gps = { status: "manual", distance: null, accuracy: null };
const places = {
  blr: ["Bengaluru", "Karnataka", "Bengaluru Urban", "Jayanagar Metro Station", 12.938, 77.581],
  hyd: ["Hyderabad", "Telangana", "Hyderabad", "Ameerpet Metro Station", 17.437, 78.444],
  mum: ["Mumbai", "Maharashtra", "Mumbai Suburban", "Lower Malad Metro Station", 19.177, 72.834],
  del: ["New Delhi", "Delhi", "New Delhi", "Rajiv Chowk Metro Station", 28.632, 77.219],
  che: ["Chennai", "Tamil Nadu", "Chennai", "Egmore Metro Station", 13.079, 80.261],
  gnd: ["Gandhinagar", "Gujarat", "Gandhinagar", "Infocity Metro Station", 23.195, 72.635],
  other: ["Mysuru", "Karnataka", "Mysuru", "Rajiv Chowk Metro Station", 28.632, 77.219],
  "wrong-state": ["New Delhi", "Gujarat", "New Delhi", "Rajiv Chowk Metro Station", 28.632, 77.219],
  "wrong-district": ["New Delhi", "Delhi", "", "Rajiv Chowk Metro Station", 28.632, 77.219],
  "del-gps": ["New Delhi", "Delhi", "New Delhi", "Rajiv Chowk Metro Station", 28.632, 77.219],
};
export function routeFixture(row) {
  const [city, state, district, feature, lat, lon] = places[row.place];
  const place = { city, state, district, locality: "Fixture locality", address: feature, pin: { lat, lon },
    gps: row.place === "del-gps" ? { status: "mismatch", distance: 1000, accuracy: 30 } : gps, explanation: "" };
  return proposeRoute(place, row.category, row.proof === false ? null : { source: "Geoapify", type: "amenity", feature }, row.flags ?? []);
}

export function measure() {
  const counts = { tp: 0, fp: 0, tn: 0, fn: 0, ambiguous: 0 };
  const matching = evaluation.matching.map(({ id, incoming, existing, same }) => {
    const outcome = matchFixture(incoming, existing)?.candidate.quality ?? "none";
    const predicted = outcome === "probable";
    const metric = same === null ? "ambiguous" : same ? predicted ? "tp" : "fn" : predicted ? "fp" : "tn";
    counts[metric]++;
    return { id, same, outcome, metric };
  });
  const routing = evaluation.routing.map((row) => {
    const { proposed, options } = routeFixture(row);
    const correct = proposed === row.expected && (!row.refs || JSON.stringify(row.refs) === JSON.stringify(options));
    return { id: row.id, expected: row.expected ?? "manual", outcome: proposed ?? "manual", correct };
  });
  return { counts, matching, routing, routeCorrect: routing.filter(({ correct }) => correct).length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = measure();
  console.table(results.matching);
  console.log("Synthetic matching counts", results.counts);
  console.table(results.routing);
  console.log(`Synthetic proposal/manual route accuracy ${results.routeCorrect}/${results.routing.length}`);
}
