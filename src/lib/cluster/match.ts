import { metresBetween } from "@/lib/location/model";
import { cityKey, knownCity, knownState, normalizedName, stateKey } from "@/lib/location/names";
import { nearImageHash } from "@/lib/verify/hash";
import type { Candidate, ExistingIncident, IntakeIdentity, MatchMethod, MatchText, SemanticOpinion } from "./model";

export type MatchPolicy = { radius: number; days: number; lexical: number };

export function matchPolicy(env: Record<string, string | undefined> = process.env): MatchPolicy {
  function bounded(key: string, value: number, min: number, max: number) {
    const at = Number(env[key]?.trim() || value);
    return Number.isFinite(at) && at >= min && at <= max ? at : value;
  }
  return {
    radius: bounded("VAANISETU_CLUSTER_RADIUS_M", 180, 30, 500),
    days: bounded("VAANISETU_CLUSTER_WINDOW_DAYS", 30, 1, 90),
    lexical: bounded("VAANISETU_CLUSTER_LEXICAL_THRESHOLD", 0.52, 0.35, 0.9),
  };
}

const skip = new Set(["a", "an", "at", "the", "is", "are", "be", "been", "was", "has", "have", "of", "and", "from", "in", "on", "for", "to", "by", "this", "that", "it", "there", "with", "into", "since", "near", "beside", "outside", "opposite", "please", "report", "issue", "currently", "our", "my", "very"]);
const genericPlace = new Set(["near", "public", "school", "park", "main", "road", "street", "lane", "gate", "colony", "area", "village", "city", "market", "bus", "stop", "metro", "station", "junction", "temple", "hospital", "bridge", "block", "sector", "ward", "building", "water", "pipe", "pole", "office", "crossing", "front", "entrance", "corner", "center", "centre", "shop", "outside", "next", "left", "right", "east", "west", "north", "south", "point"]);
const geographyWords = new Set(["road", "street", "lane", "ward", "sector", "gate", "block", "junction", "building"]);

const zeroDigits = [0x966, 0xae6, 0xbe6, 0xc66, 0xce6];

export function normalizeIssue(text: string) {
  const digits = text.replace(/[०-९૦-૯௦-௯౦-౯೦-೯]/gu, (digit) => {
    const code = digit.codePointAt(0)!;
    return String(code - zeroDigits.find((zero) => code >= zero && code < zero + 10)!);
  });
  return normalizedName(digits).replace(/\b(?:number|no) (?=\d)/g, "")
    .replace(/\b(?:leakage|leaking|leaks|leaked)\b/g, "leak")
    .replace(/\b(?:pipelines?|pipes?)\b/g, "pipe")
    .replace(/\b(?:drinking water|potable water)\b/g, "water")
    .replace(/\b(?:potholes)\b/g, "pothole")
    .replace(/\b(?:street lights?|street lamps?|streetlights)\b/g, "streetlight")
    .replace(/\b(?:rubbish|trash|garbage)\b/g, "waste")
    .replace(/\b(?:stopped working|not working|out of order|unlit)\b/g, "broken");
}

function tokens(text: string) {
  return new Set(normalizeIssue(text).split(" ").filter((part) => part.length > 1 && !skip.has(part)));
}

function overlap(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const part of a) if (b.has(part)) shared++;
  return 2 * shared / (a.size + b.size);
}

function english(report: MatchText) {
  return report.language === "en-IN" ? report.transcript : report.translation;
}

function issueSimilarity(a: MatchText, b: MatchText) {
  const x = english(a);
  const y = english(b);
  if (x && y) return overlap(tokens(x), tokens(y));
  return a.language === b.language ? overlap(tokens(a.transcript), tokens(b.transcript)) : 0;
}

function waterSymptoms(text: string) {
  const normalized = normalizeIssue(text);
  return new Set([
    /\b(?:leak|burst|ruptur\w*|spray\w*|gush\w*)\b/u.test(normalized) && "leak",
    /\b(?:outage|no water|water cut|low pressure|no supply|water shortage)\b/u.test(normalized) && "supply",
    /\b(?:contaminat\w*|muddy|discolou?r\w*|dirty water)\b/u.test(normalized) && "quality",
  ].filter(Boolean));
}

function assetNumbers(text: string, allowed?: ReadonlySet<string>) {
  const result = new Map<string, Set<string>>();
  for (const hit of normalizeIssue(text).matchAll(/\b(gate|pole|pipe|valve|hydrant|ward|sector|street|road|lane|block|building|bus|route|platform|bin|drain|pothole)\s+([a-z]?\d+[a-z]?)\b/giu)) {
    if (allowed && !allowed.has(hit[1])) continue;
    const values = result.get(hit[1]) ?? new Set<string>();
    values.add(hit[2]);
    result.set(hit[1], values);
  }
  return result;
}

function conflictingAssets(a: Map<string, Set<string>>, b: Map<string, Set<string>>) {
  for (const [kind, values] of a) {
    const other = b.get(kind);
    if (other && ![...values].some((id) => other.has(id))) return true;
  }
  return false;
}

function addressAnchors(report: IntakeIdentity) {
  const broad = tokens([report.place.city, report.place.locality, report.place.district, report.place.state].join(" "));
  const result = new Set<string>();
  for (const phrase of [report.place.address, ...(report.clues ?? [])]) {
    for (const word of tokens(phrase)) {
      if (!genericPlace.has(word) && !skip.has(word) && !broad.has(word) && /\p{L}/u.test(word)) result.add(word);
    }
    for (const [kind, ids] of assetNumbers(phrase, geographyWords)) for (const id of ids) result.add(`${kind}:${id}`);
  }
  return result;
}

type Signals = { anchorStrength: number; distance: number | null; lexical: number; photo: boolean; age: number; specific: boolean; sameWaterAsset: boolean };

export function compareLocations(draft: IntakeIdentity, existing: ExistingIncident, settings: MatchPolicy, now: number): Signals | null {
  if (!draft.category || draft.category !== existing.category || (existing.status === "resolved" || existing.stage === "closed")) return null;
  if (!draft.place.city || !existing.place.city || cityKey(draft.place.city) !== cityKey(existing.place.city)) return null;
  if (!draft.place.state || !existing.place.state || stateKey(draft.place.state) !== stateKey(existing.place.state)) return null;
  const age = now - Date.parse(existing.activeAt);
  if (!Number.isFinite(age) || age > settings.days * 86_400_000) return null;
  const distance = draft.place.pin && existing.place.pin ? metresBetween(draft.place.pin, existing.place.pin) : null;
  if (distance !== null && distance > settings.radius) return null;

  // Road defects are point incidents. A shared street is insufficient when their pins are separated.
  if (draft.category === "Roads" && distance !== null && distance > settings.radius / 2) return null;

  const a = assetNumbers([draft.place.address, english(draft) ?? draft.transcript].join(" "));
  const b = assetNumbers([existing.place.address, english(existing) ?? existing.transcript].join(" "));
  if (conflictingAssets(a, b)) return null;
  const draftText = english(draft) ?? draft.transcript;
  const priorText = english(existing) ?? existing.transcript;
  const first = tokens(draftText);
  const second = tokens(priorText);
  if (draft.category === "Roads" && [["northbound", "southbound"], ["eastbound", "westbound"]].some(([one, two]) =>
    (first.has(one) && second.has(two) || first.has(two) && second.has(one)) &&
    !(first.has(one) && first.has(two) || second.has(one) && second.has(two)))) return null;
  const named = assetNumbers(draftText);
  const priorNamed = assetNumbers(priorText);
  const sharedAsset = [...named].some(([kind, ids]) => !geographyWords.has(kind) &&
    [...ids].some((id) => priorNamed.get(kind)?.has(id)));
  let sameWaterAsset = false;
  if (draft.category === "Water supply") {
    const current = waterSymptoms(english(draft) ?? "");
    const prior = waterSymptoms(english(existing) ?? "");
    if (current.size && prior.size && ![...current].some((symptom) => prior.has(symptom))) return null;
    sameWaterAsset = sharedAsset && [...current].some((symptom) => prior.has(symptom));
  }

  const anchorStrength = overlap(addressAnchors(draft), addressAnchors(existing));
  const addressSimilarity = overlap(tokens(draft.place.address), tokens(existing.place.address));
  const localityMatch = normalizedName(draft.place.locality) && normalizedName(draft.place.locality) === normalizedName(existing.place.locality);
  // A different reported address is contrary evidence even when pins are close.
  if (anchorStrength < 0.35 && (!localityMatch || addressSimilarity < 0.45)) return null;
  const lexical = issueSimilarity(draft, existing);
  const photo = Boolean(draft.photoHash !== existing.photoHash &&
    draft.visualHash && existing.visualHash && nearImageHash(draft.visualHash, existing.visualHash));
  const sharedTerms = [...first].filter((term) => second.has(term) && !genericPlace.has(term));
  const specific = sharedAsset || sharedTerms.length >= 5;
  return { anchorStrength, distance, lexical, photo, age: Math.max(0, age), specific, sameWaterAsset };
}

export function rankIncident(
  draft: IntakeIdentity, existing: ExistingIncident, settings: MatchPolicy, now: number, semantic?: SemanticOpinion,
) {
  const signals = compareLocations(draft, existing, settings, now);
  if (!signals || semantic === "distinct" || !existing.category) return null;
  const { anchorStrength, distance, lexical, photo, age, specific, sameWaterAsset } = signals;
  const accuracy = Math.max(draft.pinAccuracy ?? 0, existing.pinAccuracy ?? 0);
  const pointIncident = draft.category === "Roads";
  const close = distance !== null && (!pointIncident ||
    distance <= settings.radius / 6 && accuracy <= settings.radius / 6 && (specific || semantic === "similar"));
  const probable = close && anchorStrength >= 0.6 && !draft.locationUncertain && !existing.locationUncertain &&
    (sameWaterAsset || specific && lexical >= settings.lexical || semantic === "similar");
  if (!probable && !sameWaterAsset && (lexical < Math.max(0.3, settings.lexical - 0.17) && semantic !== "similar")) return null;

  const method: MatchMethod = lexical >= settings.lexical || semantic !== "similar" ? "text" : "semantic";
  const score = Number(probable) + (method === "semantic" ? 0.54 : lexical) * 0.42 + anchorStrength * 0.32 +
    (distance === null ? 0 : (1 - distance / settings.radius) * 0.14) + (photo ? 0.06 : 0) +
    (1 - age / (settings.days * 86_400_000)) * 0.06;
  const candidate: Candidate = {
    id: existing.id, ticket: existing.ticket, category: existing.category,
    city: knownCity(existing.place.city), state: knownState(existing.place.state),
    nearPin: distance !== null,
    reportedAt: existing.reportedAt, status: existing.status, ...(existing.stage && { stage: existing.stage }), reportCount: existing.reportCount,
    estimatedResolution: existing.estimatedResolution, quality: probable ? "probable" : "review", method,
  };
  return { score, candidate, reportId: existing.reportId };
}
