import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { evaluation, matchFixture, measure } from "./evaluate-phase4.mjs";

const { matchPolicy, rankIncident } = await import("../src/lib/cluster/match.ts");
const { compareSemantic, semanticKey, semanticText } = await import("../src/lib/cluster/semantic.ts");
const { clusterCopy } = await import("../src/lib/cluster/copy.ts");
const { languages } = await import("../src/lib/domain.ts");
const { hasPlace } = await import("../src/lib/intake/details.ts");
const { locationClues } = await import("../src/lib/location/clues.ts");
const { createGeoapify } = await import("../src/lib/location/geocoder.ts");
const { evidenceFlags } = await import("../src/lib/routing/route.ts");
const { database } = await import("../src/lib/db/sqlite.ts");
const { locationDigest, savePhase4Receipt, readPhase4Receipt } = await import("../src/lib/db/phase4-receipts.ts");

test("local text matching handles Telugu, Hindi and English with saved translations and exposes only tracking fields", () => {
  for (const [x, y] of [["telugu", "english"], ["hindi", "english"], ["telugu", "hindi"]]) {
    const result = matchFixture(x, y).candidate;
    assert.equal(result.quality, "probable");
    assert.equal(result.method, "text");
    assert.equal(result.estimatedResolution, null);
    assert.equal(result.nearPin, true);
    assert.deepEqual(Object.keys(result).sort(), ["id", "ticket", "category", "city", "state", "nearPin",
      "reportedAt", "status", "reportCount", "estimatedResolution", "quality", "method"].sort());
  }
});

test("local matching guards against nearby distinct assets, recurrence and the reuse of an unrelated photo", () => {
  for (const key of ["other-pipe", "other-street", "dirty-water", "drain", "far", "other-city", "reused-photo"]) {
    assert.equal(matchFixture(key, "english"), null, key);
  }
  assert.equal(matchFixture("hindi", "resolved"), null);
  assert.equal(matchFixture("hindi", "old"), null);
  assert.equal(matchFixture("ambiguous", "ambiguous").candidate.quality, "review");
  assert.equal(matchFixture("no-pin", "english").candidate.quality, "review");
  assert.equal(matchFixture("gps-mismatch", "english").candidate.quality, "review");
  assert.deepEqual(matchPolicy({ VAANISETU_CLUSTER_RADIUS_M: "20000", VAANISETU_CLUSTER_LEXICAL_THRESHOLD: "text" }), matchPolicy({}));
});

test("a real semantic opinion can improve a lexical miss only with compatible pin, anchors and category", () => {
  const place = { city: "Gandhinagar", state: "Gujarat", district: "Gandhinagar", locality: "Fixture colony",
    address: "Sapphire Library Gate 7", pin: { lat: 23.21, lon: 72.63 } };
  const now = Date.now();
  const draft = { language: "en-IN", transcript: "Potable water is spraying from a cracked service connection.", translation: null, category: "Water supply", place };
  const existing = { ...draft, id: "incident", reportId: "report", ticket: "VS-TEST", status: "received", reportCount: 1,
    estimatedResolution: null, activeAt: new Date(now).toISOString(), reportedAt: new Date(now).toISOString(),
    transcript: "A broken municipal main sends liquid rushing into the nearby gutter." };
  assert.equal(rankIncident(draft, existing, matchPolicy({}), now), null);
  assert.equal(rankIncident(draft, existing, matchPolicy({}), now, "similar").candidate.method, "semantic");
  assert.equal(rankIncident({ ...draft, place: { ...place, pin: null } }, existing, matchPolicy({}), now, "similar").candidate.quality, "review");
  assert.equal(rankIncident({ ...draft, category: "Drainage" }, existing, matchPolicy({}), now, "similar"), null);
});

test("semantic requests are bounded, redacted, cached and fail back to local matching", async () => {
  assert.equal(semanticKey({}), null);
  assert.equal(semanticKey({ VAANISETU_CLUSTER_SEMANTICS: "sarvam" }), null);
  assert.equal(semanticKey({ VAANISETU_CLUSTER_SEMANTICS: "sarvam", SARVAM_API_KEY: "fake" }), "fake");
  assert.equal(semanticKey({ VAANISETU_CLUSTER_SEMANTICS: "sarvam", VAANISETU_AI_PROVIDER: "off", SARVAM_API_KEY: "fake" }), null);
  assert.equal(semanticText("Fixture person@invalid.example and 9912345678"), "Fixture [redacted] and [redacted]");
  const pairs = Array.from({ length: 4 }, (_, i) => ({ id: String(i), incoming: `Fixture vessel ${i}`, existing: `Fixture tank ${i}` }));
  let calls = 0;
  const success = async (url, options) => {
    calls++;
    assert.equal(url, "https://api.sarvam.ai/v1/chat/completions");
    const { messages } = JSON.parse(options.body);
    assert.equal(JSON.parse(messages[1].content).length, 3);
    return Response.json({ choices: [{ message: { content: JSON.stringify({ comparisons: ["similar", "uncertain", "distinct"] }) } }] });
  };
  assert.equal((await compareSemantic(pairs, "fake", () => false, success)).size, 0);
  assert.equal(calls, 0);
  assert.deepEqual([...(await compareSemantic(pairs, "fake", () => true, success)).values()], ["similar", "uncertain", "distinct"]);
  assert.equal((await compareSemantic(pairs, "fake", () => true, success)).size, 3);
  assert.equal(calls, 1);
  assert.equal((await compareSemantic([{ ...pairs[3], incoming: "Offline public fixture" }], "fake", () => true,
    async () => new Response(null, { status: 503 }))).size, 0);
});

test("location clues discard durations and issue details, and all seven duplicate prompts have text", () => {
  const text = "Water has been leaking for six days, wasting 300 litres near Sapphire Library Gate 7.";
  assert.deepEqual(locationClues(["six days", "wasting 300 litres", "Water has been leaking", "near Sapphire Library Gate 7", "opposite the market"], [text]), ["near Sapphire Library Gate 7"]);
  assert.deepEqual(locationClues(["పాఠశాల దగ్గర", "మూడు రోజులు", "నీరు కారుతోంది"], ["పాఠశాల దగ్గర మూడు రోజులు నీరు కారుతోంది"]), ["పాఠశాల దగ్గర"]);
  for (const value of ["..!", " — ... ", "123"] ) assert.equal(hasPlace(value), false);
  for (const { code } of languages) {
    assert.ok(clusterCopy(code).duplicate.length > 50);
    assert.ok(Object.values(clusterCopy(code)).every(Boolean));
  }
});

test("geocoder proof rejects coarse, low-confidence and distant reverse results", async () => {
  const row = { country_code: "in", formatted: "Sapphire Library Metro Station", name: "Sapphire Library Metro Station",
    city: "Bengaluru", district: "Bengaluru Urban", state: "Karnataka", lat: 12.95, lon: 77.58, result_type: "amenity",
    rank: { confidence: 0.91 } };
  const provider = (changes = {}) => createGeoapify("demo", async () => Response.json({ results: [{ ...row, ...changes }] }));
  assert.equal((await provider()("Sapphire Library Metro Station", "en-IN"))[0].proof?.type, "amenity");
  assert.equal((await provider({ result_type: "city" })("Bengaluru", "en-IN"))[0].proof, null);
  assert.equal((await provider({ rank: { confidence: 0.3 } })("Sapphire Library", "en-IN"))[0].proof, null);
  const wrong = { lat: 13, lon: 77.58 };
  assert.equal((await provider()(wrong, "en-IN"))[0].proof, null);
  assert.deepEqual((await provider()(wrong, "en-IN"))[0].pin, wrong);
});

test("selected place receipt is bound to exact address, pin and owning citizen", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vaani-unit-"));
  const original = process.env.VAANISETU_DB_PATH;
  process.env.VAANISETU_DB_PATH = join(dir, "location.sqlite");
  const db = database();
  try {
    const one = { id: "one", role: "citizen" };
    const two = { id: "two", role: "citizen" };
    for (const { id, role } of [one, two]) db.prepare("INSERT INTO users (id, role, display_name, created_at) VALUES (?, ?, 'Demo', ?)").run(id, role, new Date().toISOString());
    const place = { city: "Delhi", state: "Delhi", district: "New Delhi", locality: "Connaught Place", address: "Rajiv Chowk Metro Station",
      pin: { lat: 28.6328, lon: 77.2197 } };
    const proof = { source: "Geoapify", type: "amenity", feature: "Rajiv Chowk Metro Station" };
    const receipt = savePhase4Receipt(one, "place", locationDigest(place), proof);
    assert.deepEqual(readPhase4Receipt(one, "place", receipt, locationDigest(place)), proof);
    assert.equal(readPhase4Receipt(two, "place", receipt, locationDigest(place)), null);
    for (const edited of [{ ...place, address: "Another station" }, { ...place, pin: { lat: 28.63, lon: 77.2197 } }]) {
      assert.equal(readPhase4Receipt(one, "place", receipt, locationDigest(edited)), null);
    }
  } finally {
    db.close();
    if (original === undefined) delete process.env.VAANISETU_DB_PATH;
    else process.env.VAANISETU_DB_PATH = original;
    await rm(dir, { recursive: true, force: true });
  }
});

test("labelled route cases match the catalogue scope or defer to an officer", () => {
  assert.equal(measure().routeCorrect, evaluation.routing.length);
  assert.deepEqual(evidenceFlags({ exactDuplicate: true, photoLocation: "possible_mismatch", vision: "pending" }), ["photo", "vision"]);
  assert.deepEqual(evidenceFlags(null), ["photo"]);
});
