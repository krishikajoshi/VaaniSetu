import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { migrations } from "../src/lib/db/schema.ts";
import { encodeWav, inspectWav } from "../src/lib/intake/wav.ts";
import { trackingSmoke } from "./smoke-phase5.mjs";
import { createFieldWorkflow } from "./field-workflow.mjs";
import { authorities } from "../src/lib/routing/catalogue.ts";

const scratch = await mkdtemp(join(tmpdir(), "vaanisetu-smoke-"));
const dbPath = join(scratch, "smoke.sqlite");
let server;
let base;
let logs = "";
const legacyToken = randomBytes(32).toString("hex");
const legacyCookie = `vaanisetu_demo_citizen=${legacyToken}`;
const originalText = "Legacy Phase 1 example";
const audioCode = randomBytes(24).toString("hex");
const hash = (value) => createHash("sha256").update(value).digest("hex");

function seedPhase1() {
  const db = new DatabaseSync(dbPath);
  try {
    const now = new Date().toISOString();
    db.exec(migrations[0]);
    db.exec("PRAGMA user_version = 1");
    db.prepare("INSERT INTO users VALUES ('legacy-citizen', 'citizen', 'Demo citizen', ?)").run(now);
    db.prepare("INSERT INTO sessions VALUES (?, 'legacy-citizen', ?)").run(hash(legacyToken), new Date(Date.now() + 3_600_000).toISOString());
    db.prepare("INSERT INTO incidents VALUES ('legacy-incident', 'Mysuru', 'Roads', 'received', 'manual_review', NULL, ?, ?)").run(now, now);
    db.prepare("INSERT INTO reports (id, incident_id, reporter_id, language, transcript, created_at) VALUES ('legacy-report', 'legacy-incident', 'legacy-citizen', 'en-IN', ?, ?)").run(originalText, now);
  } finally { db.close(); }
}

async function start(options = {}) {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  base = `http://127.0.0.1:${port}`;
  logs = "";
  server = spawn(process.execPath, ["scripts/start.mjs"], {
    env: {
      PATH: process.env.PATH, NODE_ENV: "production", PORT: String(port),
      NEXT_TELEMETRY_DISABLED: "1", VAANISETU_DB_PATH: dbPath,
      ...(options.cameraOnly ? {} : { VAANISETU_EVALUATION_UPLOADS: "1" }),
      ...(options.mockVision ? { VAANISETU_VISION_PROVIDER: "gemini", GEMINI_API_KEY: "test-only", GEOAPIFY_API_KEY: "test-only" } : {}),
      ...(options.audioAccess ? { VAANISETU_DEMO_AUDIO_ACCESS_CODE: audioCode } : {}),
      ...(options.mockAI ? {
        SARVAM_API_KEY: "test-only", NODE_OPTIONS: `--import=${new URL("./fixtures/sarvam-track-mock.mjs", import.meta.url).href}`,
        MOCK_TRACK_LOG: join(scratch, "provider.jsonl"),
      } : {}),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (data) => { logs += data; });
  server.stderr.on("data", (data) => { logs += data; });

  for (let attempt = 0; attempt < 120; attempt++) {
    if (server.exitCode !== null) break;
    try {
      const ready = await request("/api/health");
      if (ready.ok) return;
    } catch {}
    await delay(125);
  }
  throw new Error(`Production server did not become healthy.\n${logs}`);
}

async function stop() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, "exit");
  server.kill();
  await exited;
}

function request(path, options = {}) {
  return fetch(base + path, { redirect: "manual", signal: AbortSignal.timeout(6000), ...options });
}

function post(path, form, cookie, options = {}) {
  return request(path, {
    method: "POST",
    headers: {
      Origin: options.origin ?? base,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(options.json ? { Accept: "application/json" } : {}),
    },
    body: form instanceof FormData ? form : new URLSearchParams(form),
  });
}

async function page(path, cookie) {
  const response = await request(path, { headers: cookie ? { Cookie: cookie } : {} });
  assert.equal(response.status, 200, path);
  return response.text();
}

async function demo(role) {
  const response = await post("/api/demo", { role });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), `/${role}`);
  const cookie = response.headers.getSetCookie()[0];
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=lax/i);
  return cookie.split(";")[0];
}

function reportId(location) {
  const match = location?.match(/^\/citizen\?saved=1#report-([a-f0-9-]{36})$/);
  assert.ok(match, `Report save should redirect to its reference. Received ${location}`);
  return match[1];
}

const input = {
  city: "Mysuru", location: "Near the public school", transcript: "Water leakage from the pipe",
  language: "en-IN", selectedLanguage: "te-IN", category: "Water supply", demoConsent: "agreed", confirmed: "yes",
};
const wav = encodeWav([Float32Array.from({ length: 16000 }, (_, index) => Math.sin(index / 20) * 0.25)], 16000);
const fixtureAudio = new Blob([wav], { type: "audio/wav" });

const place = { state: "Karnataka", district: "Mysuru", city: input.city, locality: "Public school area", address: input.location, pin: { lat: 12.3, lon: 76.6 } };
const placeFields = { place: JSON.stringify(place), locationConfirmed: "yes" };
const picture = await sharp({ create: { width: 144, height: 96, channels: 3, background: "#597d50" } })
  .composite([{ input: Buffer.from('<svg width="40" height="90"><rect width="40" height="90" fill="#d3a07d"/></svg>'), left: 40, top: 3 }])
  .png().toBuffer();
const fixturePhoto = new Blob([picture], { type: "image/png" });
const fieldWork = createFieldWorkflow({post,request,page,dbPath,image:fixturePhoto});

async function upload(citizen, image = fixturePhoto, consent = "yes", sharing = {}) {
  const form = new FormData();
  form.set("photoConsent", consent);
  for (const [key,value] of Object.entries(sharing)) form.set(key,value);
  form.set("photo", image, "synthetic.png");
  return post("/api/photos", form, citizen);
}

async function stage(citizen, sharing) {
  const response = await upload(citizen,fixturePhoto,"yes",sharing);
  assert.equal(response.status, 201, `Stage failed: ${response.status}`);
  return (await response.json()).photo;
}

async function createClipReport(citizen, share, clip = fixtureAudio) {
  const form = new FormData();
  const fields = { ...input, ...placeFields, photoId: (await stage(citizen)).id, retainAudio: "yes", micConsent: "yes", shareAudio: share ? "yes" : "no" };
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  form.set("audio", clip, "synthetic.wav");
  return post("/api/reports", form, citizen, { json: true });
}

try {
  seedPhase1();
  await start();
  assert.match(await page("/"), /Your city/);
  assert.equal((await request("/neighborhood-voice.jpg")).status, 200);
  assert.match(await page("/voice-capture.js"), /registerProcessor/);
  assert.match(await page("/demo"), /Simulated officer portal/);
  const legacyPage = await page("/citizen", legacyCookie);
  assert.match(legacyPage, /Legacy Phase 1 example/);
  assert.match(legacyPage, /Legacy report without mandatory evidence/);
  assert.match(legacyPage, /VS-LEGACY-R/);
  const lockedPortal = await request("/officer");
  if (lockedPortal.status === 200) {
    const gatedPage = await lockedPortal.text();
    assert.match(gatedPage, /http-equiv="refresh"[^>]+url=\/demo\?role=officer/);
    assert.doesNotMatch(gatedPage, /Incident queue/);
  } else {
    assert.equal(lockedPortal.status, 307);
    assert.equal(lockedPortal.headers.get("location"), "/demo?role=officer");
  }
  assert.equal((await post("/api/demo", { role: "officer" }, undefined, { origin: "https://other.example" })).status, 403);
  console.log("PASS keyless production boot, landing assets, cross-origin rejection and a migrated Phase 1 report");

  const citizen = await demo("citizen");
  const otherCitizen = await demo("citizen");
  const officer = await demo("officer");
  const citizenPage = await page("/citizen", citizen);
  assert.match(citizenPage, /No saved reports yet/);
  assert.match(citizenPage, /Sarvam AI is not configured/);
  for (const [code, title] of [["en-IN","Citizen portal"], ["hi-IN","नागरिक पोर्टल"], ["te-IN","పౌరుల పోర్టల్"],
    ["kn-IN","ನಾಗರಿಕ ಪೋರ್ಟಲ್"], ["ta-IN","குடிமக்கள் தளம்"], ["gu-IN","નાગરિક પોર્ટલ"], ["mr-IN","नागरिक पोर्टल"]]) {
    const localized = await page("/citizen", `${citizen}; vaanisetu_language=${code}`);
    assert.ok(localized.includes(title), code);
  }
  for (const task of ["transcribe", "analyze", "speak"]) {
    const unavailable = await post(`/api/intake/${task}`, { ...input, externalConsent: "yes" }, citizen);
    assert.equal(unavailable.status, 503);
    assert.deepEqual(await unavailable.json(), { error: "notConfigured" });
  }
  const noConsent = await post("/api/intake/analyze", input, citizen);
  assert.equal(noConsent.status, 403);

  assert.equal((await post("/api/reports", input, officer)).headers.get("location"), "/demo?role=citizen");
  assert.equal((await post("/api/reports", { ...input, demoConsent: "" }, citizen)).headers.get("location"), "/citizen?error=invalid#new-report");
  assert.equal((await post("/api/reports", { ...input, location: "" }, citizen)).headers.get("location"), "/citizen?error=invalid#new-report");
  assert.equal((await post("/api/reports", { ...input, confirmed: "" }, citizen)).headers.get("location"), "/citizen?error=invalid#new-report");
  assert.equal((await post("/api/reports", { ...input, ...placeFields }, citizen, { json: true })).status, 422);
  const draftText = "Synthetic unfinished intake";
  const draft = await post("/api/drafts", { ...input, ...placeFields, transcript: draftText }, citizen);
  assert.equal(draft.status, 200);
  const recovered = await request("/api/drafts", { headers: { Cookie: citizen } });
  assert.equal((await recovered.json()).draft.payload.text, draftText);
  const inaccessible = await request("/api/drafts", { headers: { Cookie: otherCitizen } });
  assert.equal((await inaccessible.json()).draft, null);
  assert.ok(!(await page("/officer", officer)).includes(draftText));
  assert.equal((await post("/api/geocode", { query: "Mysuru", language: "en-IN", consent: "yes" }, citizen)).status, 503);

  const malformedPhoto = await upload(citizen, new Blob([picture.subarray(0, 42)], { type: "image/png" }));
  assert.equal(malformedPhoto.status, 422);
  const oversizedPhoto = await upload(citizen, new Blob([new Uint8Array(8 * 1024 * 1024 + 1)], { type: "image/png" }));
  assert.equal(oversizedPhoto.status, 422);
  assert.equal((await upload(citizen, fixturePhoto, "no")).status, 422);
  const photo = await stage(citizen);
  assert.equal(photo.exif, false);
  assert.equal(photo.vision, "not_configured");
  const photoPath = `/api/photos/${photo.id}`;
  const ownerOptions = { headers: { Cookie: citizen } };
  assert.equal((await request(photoPath)).status, 404);
  assert.equal((await request(photoPath, { headers: { Cookie: otherCitizen } })).status, 404);
  assert.equal((await request(photoPath + "?view=officer", { headers: { Cookie: officer } })).status, 404);
  assert.equal((await request(photoPath, ownerOptions)).headers.get("content-type"), "image/jpeg");
  assert.equal((await post(photoPath, { action: "assess", consent: "yes", description: input.transcript }, citizen)).status, 503);

  const submitFields = { ...input, ...placeFields, photoId: photo.id };
  const deniedFields = { ...submitFields, gpsConsent: "yes", gps: JSON.stringify({ kind: "denied" }) };
  assert.equal((await post("/api/reports", { ...submitFields, locationConfirmed: "" }, citizen)).headers.get("location"), "/citizen?error=placeRequired#new-report");
  assert.equal((await post("/api/reports", { ...submitFields, language: "te-IN" }, citizen)).headers.get("location"), "/citizen?error=language#new-report");
  assert.equal((await post("/api/reports", { ...submitFields, language: "te-IN", transcript: "పాఠశాల near the pipe" }, citizen)).headers.get("location"), "/citizen?error=language#new-report");
  const created = await post("/api/reports", deniedFields, citizen);
  assert.equal(created.status, 303);
  const id = reportId(created.headers.get("location"));
  const preference = created.headers.getSetCookie()[0].split(";")[0];
  assert.equal(preference, "vaanisetu_language=te-IN");
  const selected = await page("/citizen", `${citizen}; ${preference}`);
  assert.ok(selected.includes(input.transcript) && selected.includes("పౌరుల పోర్టల్"));
  assert.ok(!(await page("/citizen", otherCitizen)).includes(input.transcript));
  const queue = await page("/officer", officer);
  assert.ok(queue.replaceAll("<!-- -->", "").includes("Water supply · Rule-based"));
  assert.match(queue, /Awaiting officer assignment/);
  assert.match(queue, /Location permission denied/);
  assert.ok(queue.replaceAll("<!-- -->", "").includes("Photo GPS unavailable"));
  assert.equal((await request(photoPath + "?view=officer", { headers: { Cookie: officer } })).status, 200);
  assert.equal((await request(photoPath + "?view=officer", ownerOptions)).status, 404);
  assert.equal((await (await request("/api/drafts", ownerOptions)).json()).draft, null);
  console.log("PASS photo submission gate, isolated draft recovery, file limits, missing metadata and geocoder / AI fallback");
  console.log("PASS seven language views, preference cookie, missing-credential fallback, confirmation gates and rule-based classification");

  const reviewPath = `/api/reports/${id}`;
  const original = readIncident(id);
  const update = { message: "The simulated desk is reviewing this example." };
  assert.equal((await post(reviewPath, update, citizen)).headers.get("location"), "/demo?role=officer");
  assert.match((await post("/api/tracking", { ...decision("stage", original.incident), expected: "received", stage: "under_verification" }, officer)).headers.get("location"), /saved=1/);
  const firstReply = await post("/api/messages", { scope: "private", target: id, body: update.message,
    confirmed: "yes", language: "en-IN", nonce: randomUUID() }, officer, { json: true });
  assert.equal(firstReply.status, 201);
  assert.ok((await page("/officer?status=under_verification", officer)).includes(input.transcript));
  assert.ok(!(await page("/officer?status=received", officer)).includes(input.transcript));
  assert.match((await post(reviewPath, { status: "resolved" }, officer)).headers.get("location"), /error=transition/);
  const path = "/api/tracking";
  assert.match((await post(path, { ...decision("verify", original.incident), verification: "reviewed" }, officer)).headers.get("location"), /error=transition/);
  const verify = (method) => post(path, { ...decision("work", original.incident), method }, officer, { json:true });
  assert.equal((await verify("inspection")).status,200);
  assert.equal((await verify("field")).status,409);
  await fieldWork(original.incident,"field_verification",{checkScope:true,citizenPhoto:{id:photo.id,shared:false}});
  assert.equal((await verify("field")).status,200);
  assert.match((await post(`/api/incidents/${original.incident}`, { action:"route", choice:"simulation", reviewed:"yes",
    reason:"Synthetic school maintenance desk owns the fixture." }, officer)).headers.get("location"), /saved=1/);
  assert.match((await post(path, { ...decision("stage", original.incident), expected:"under_verification", stage:"assigned" }, officer)).headers.get("location"), /saved=1/);
  assert.match((await post(path, { ...decision("stage", original.incident), expected:"assigned", stage:"in_progress" }, officer)).headers.get("location"), /error=transition/);
  await fieldWork(original.incident,"resolution",{officer});
  assert.match((await post(path, { ...decision("stage", original.incident), expected: "work_completed", stage: "closed" }, officer)).headers.get("location"), /saved=1/);
  assert.match((await post(path, { ...decision("stage", original.incident), expected: "closed", stage: "under_verification" }, officer)).headers.get("location"), /error=transition/);
  const tracking = await page("/citizen", citizen);
  assert.ok(tracking.includes(update.message));
  assert.ok(tracking.includes("ముగిసింది"), "closed status must follow the saved Telugu preference");

  await stop();
  await start({ audioAccess: true });
  const restarted = await page("/citizen", citizen);
  assert.ok(restarted.includes(input.transcript) && restarted.includes(update.message));
  const sqlite = new DatabaseSync(dbPath, { readOnly: true });
  try {
    assert.equal(sqlite.prepare("PRAGMA user_version").get().user_version, 12);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM subscriptions").get().total, 2);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM evidence").get().total, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM authority_mappings").get().total, authorities.length);
    const row = sqlite.prepare("SELECT language, selected_language, original_transcript, detected_language FROM reports WHERE id = ?").get(id);
    assert.deepEqual({ ...row }, { language: "en-IN", selected_language: "te-IN", original_transcript: null, detected_language: null });
  } finally { sqlite.close(); }
  console.log("PASS existing officer replies and status filters, restart persistence and schema version 12");

  const speechReceipt = randomUUID();
  const analysisReceipt = randomUUID();
  const speechInput = { ...input, language: "te-IN", transcript: "పాఠశాల దగ్గర నీరు లీక్ అవుతోంది." };
  const originalSpeech = "నీరు లీక్ అవుతోంది.";
  const analysisFixture = {
    title: "నీటి లీక్", summary: "A demo leak was reported near a school.", category: "Water supply",
    clues: ["పాఠశాల దగ్గర"], needsClarification: false, translation: "Water is leaking near the school.",
    translationUnavailable: false, source: "sarvam",
  };
  const fixtureDb = new DatabaseSync(dbPath);
  try {
    const { user_id } = fixtureDb.prepare("SELECT user_id FROM sessions WHERE token_hash = ?").get(hash(citizen.slice(citizen.indexOf("=") + 1)));
    const add = fixtureDb.prepare("INSERT INTO intake_results VALUES (?, ?, ?, ?, ?, ?)");
    const expiry = Date.now() + 60_000;
    add.run(speechReceipt, user_id, "speech", hash(wav), JSON.stringify({ transcript: originalSpeech, detected: "te-IN", uncertain: false }), expiry);
    const { transcript, language, city, location } = speechInput;
    add.run(analysisReceipt, user_id, "analysis", hash(JSON.stringify([transcript, language, city, location])), JSON.stringify(analysisFixture), expiry);
  } finally { fixtureDb.close(); }
  const duplicate = await stage(citizen);
  const confirmedVoice = { ...speechInput, ...placeFields, photoId: duplicate.id, speechReceipt, analysisReceipt, title: analysisFixture.title,
    gpsConsent: "yes", gps: JSON.stringify({ kind: "sample", sample: { lat: 14, lon: 77, accuracy: 18 } }),
    explanation: "I witnessed the issue earlier." };
  const othersPhoto = await stage(otherCitizen);
  assert.equal((await post("/api/reports", { ...confirmedVoice, photoId: othersPhoto.id }, otherCitizen, { json: true })).status, 422);
  const stale = await post("/api/reports", { ...confirmedVoice, transcript: "పాఠశాల దగ్గర మరో సమస్య." }, citizen, { json: true });
  assert.equal((await stale.json()).error, "expired");
  const enriched = await post("/api/reports", confirmedVoice, citizen, { json: true });
  assert.equal(enriched.status, 201);
  const enrichedId = reportId((await enriched.json()).location);
  const enrichedQueue = await page(`/officer?incident=${readIncident(enrichedId).incident}`, officer);
  for (const text of [originalSpeech, speechInput.transcript, analysisFixture.translation, analysisFixture.summary, "Sarvam AI"]) {
    assert.ok(enrichedQueue.includes(text));
  }
  assert.match(enrichedQueue, /Possible location mismatch/);
  assert.match(enrichedQueue, /I witnessed the issue earlier/);
  assert.match(enrichedQueue, /Exact photo match in a prior submitted demo case/);
  assert.equal((await post(photoPath, { action: "remove" }, otherCitizen)).status, 404);
  assert.equal((await post(photoPath, { action: "remove" }, citizen)).status, 303);
  assert.equal((await request(photoPath, ownerOptions)).status, 404);
  assert.match(await page(`/officer?incident=${original.incident}`, officer), /Photo withdrawn/);
  console.log("PASS GPS mismatch explanation, exact duplicate photo flag, officer evidence and owner-only deletion");
  console.log("PASS mocked provider receipts are owner-scoped, reject changed input and populate officer details");

  const tagged = await sharp({ create: { width: 96, height: 96, channels: 3, background: "#596b45" } }).withExif({
    IFD3: { GPSLatitudeRef: "N", GPSLatitude: "12/1 18/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "76/1 36/1 0/1" },
  }).jpeg().toBuffer();
  const taggedUpload = await upload(otherCitizen, new Blob([tagged], { type: "image/jpeg" }));
  assert.equal(taggedUpload.status, 201);
  const taggedMeta = (await taggedUpload.json()).photo;
  assert.equal(taggedMeta.gps, true);
  const taggedSubmit = await post("/api/reports", { ...input, ...placeFields, photoId: taggedMeta.id }, otherCitizen, { json: true });
  assert.equal(taggedSubmit.status, 201);
  const preview = await request(`/api/photos/${taggedMeta.id}`, { headers: { Cookie: otherCitizen } });
  assert.equal((await sharp(Buffer.from(await preview.arrayBuffer())).metadata()).exif, undefined);
  const photoDb = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const row = photoDb.prepare("SELECT geo_lat, geo_lon, findings FROM staged_and_submitted_photos WHERE id = ?").get(taggedMeta.id);
    assert.equal(row.geo_lat, null);
    assert.equal(row.geo_lon, null);
    assert.equal(JSON.parse(row.findings).photoLocation, "consistent");
  } finally { photoDb.close(); }
  console.log("PASS synthetic EXIF GPS comparison, stripped image metadata and discarded raw EXIF coordinates");

  const malformed = await createClipReport(citizen, true, new Blob(["not WAV audio"], { type: "audio/wav" }));
  assert.equal(malformed.status, 422);
  assert.equal((await malformed.json()).error, "unsupported");
  const savedAudio = await createClipReport(citizen, true);
  assert.equal(savedAudio.status, 201);
  const audioId = reportId((await savedAudio.json()).location);
  const audioPath = `/api/reports/${audioId}/audio`;
  assert.equal((await request(audioPath, { headers: { Cookie: otherCitizen } })).status, 404);
  assert.equal((await request(audioPath, { headers: { Cookie: officer } })).status, 404);
  assert.equal((await post(audioPath, { action: "play", code: "wrong" }, officer)).status, 404);
  const owned = await request(audioPath, { headers: { Cookie: citizen } });
  assert.equal(owned.status, 200);
  assert.equal(owned.headers.get("content-type"), "audio/wav");
  assert.equal(owned.headers.get("cache-control"), "private, no-store");
  assert.equal(Number(owned.headers.get("x-vaanisetu-audio-length")), wav.length);
  const expires = owned.headers.get("x-vaanisetu-audio-expires");
  assert.ok(Date.parse(expires) > Date.now());
  const ownedBytes = new Uint8Array(await owned.arrayBuffer());
  assert.deepEqual(ownedBytes, wav);
  assert.deepEqual(inspectWav(ownedBytes), { seconds: 1, rate: 16000 });
  const partial = await request(audioPath, { headers: { Cookie: citizen, Range: "bytes=0-43" } });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get("content-range"), `bytes 0-43/${wav.byteLength}`);
  assert.deepEqual(new Uint8Array(await partial.arrayBuffer()), wav.subarray(0, 44));
  const shared = await post(audioPath, { action: "play", code: audioCode }, officer);
  assert.equal(shared.status, 200);
  assert.equal(shared.headers.get("content-type"), "audio/wav");
  assert.equal(shared.headers.get("x-vaanisetu-audio-expires"), expires);
  assert.deepEqual(new Uint8Array(await shared.arrayBuffer()), wav);
  const privateAudio = await createClipReport(citizen, false);
  const privateId = reportId((await privateAudio.json()).location);
  assert.equal((await post(`/api/reports/${privateId}/audio`, { action: "play", code: audioCode }, officer)).status, 404);
  const audioDb = new DatabaseSync(dbPath);
  try {
    audioDb.prepare("UPDATE report_audio SET expires_at = ? WHERE report_id = ?")
      .run(new Date(Date.now() - 1000).toISOString(), privateId);
  } finally { audioDb.close(); }
  assert.equal((await request(`/api/reports/${privateId}/audio`, { headers: { Cookie: citizen } })).status, 404);
  assert.equal((await post(audioPath, { action: "delete" }, otherCitizen)).status, 404);
  assert.equal((await post(audioPath, { action: "delete" }, citizen)).status, 303);
  assert.equal((await post(audioPath, { action: "play", code: audioCode }, officer)).status, 404);
  console.log("PASS retained synthetic PCM WAV duration, owner and officer authorized retrieval, byte ranges, expiry, cross-role denial and deletion");
  await sharedWorkflow(officer);
  await scopedRouting(officer);
  await stop();
  await start({ mockAI: true, audioAccess: true });
  await trackingSmoke({ post, request, page, demo, stage, reportId, decision, readIncident, dbPath, fixtureAudio, fieldWork,
    recoverProvider: () => writeFile(join(scratch, "provider.jsonl.recovered"), ""),
    providerLog: async () => (await readFile(join(scratch, "provider.jsonl"), "utf8")).trim().split("\n").filter(Boolean).map(JSON.parse) });
  await stop();
  // Isolate the minute-long upload budget from the preceding synthetic load.
  const budget = new DatabaseSync(dbPath);
  try { budget.prepare("DELETE FROM intake_usage WHERE scope LIKE 'uploads:%'").run(); }
  finally { budget.close(); }
  await start({ cameraOnly: true, mockAI: true, mockVision: true });
  await cameraOnlySmoke(officer);
} finally {
  await stop();
  await rm(scratch, { recursive: true, force: true });
}

function readIncident(id) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return db.prepare(`SELECT i.id AS incident, i.public_ticket AS ticket, CASE WHEN i.operational_status = 'in_progress' AND EXISTS(SELECT 1 FROM incident_work w WHERE w.incident_id=i.id AND w.completed_at IS NOT NULL)
      THEN 'work_completed' ELSE i.operational_status END AS stage, i.resolution_cycle AS cycle
      FROM reports r JOIN incidents i ON i.id = r.incident_id WHERE r.id = ?`).get(id);
  } finally { db.close(); }
}

function decision(action, id) {
  return { action, id, reason: "Officer reviewed the synthetic incident.", confirmed: "yes" };
}

async function cameraOnlySmoke(officer) {
  const citizen = await demo("citizen");
  const other = await demo("citizen");
  const firstVisit = await page("/citizen", citizen);
  assert.match(firstVisit, /Set up your civic assistant/);
  assert.match(firstVisit, /Language you speak/);
  assert.doesNotMatch(firstVisit, /Device permissions/);
  assert.match(firstVisit, /External processing/);
  const settings = new URLSearchParams({ role: "citizen", interface: "en-IN", spoken: "te-IN", response: "kn-IN" });
  settings.append("consent", "camera");
  settings.append("consent", "location");
  settings.append("consent", "ai");
  settings.append("consent", "vision");
  settings.append("consent", "geocode");
  assert.equal((await post("/api/settings", settings, citizen)).status, 200);
  assert.match(await page("/citizen", citizen), /Citizen portal/);
  assert.equal((await post("/api/settings", { role: "citizen", action: "device", device: "ai" }, citizen)).status, 422);
  assert.equal((await post("/api/settings", { role: "officer", action: "device", device: "camera" }, officer)).status, 422);
  assert.equal((await post("/api/settings", { role: "citizen", action: "device", device: "microphone" }, citizen)).status, 200);
  assert.doesNotMatch(await page("/citizen", citizen), /Evaluation-only photo upload/);
  assert.equal((await upload(citizen)).status, 403);
  assert.equal((await post("/api/photos/capture", { demoConsent: "agreed" }, other)).status, 403);
  const allowed = await post("/api/photos/capture", { demoConsent: "agreed" }, citizen);
  assert.equal(allowed.status, 200);
  const { challenge } = await allowed.json();
  const cameraUpload = (actor, token, image = fixturePhoto, sharing = {}) => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ photoConsent: "yes", source: "camera", challenge: token, capturedAt: String(Date.now()),
      captureGps: JSON.stringify({ kind: "sample", sample: { ...place.pin, accuracy: 12 } }), ...sharing })) form.set(key, value);
    form.set("photo", image, "synthetic-camera.png");
    return post("/api/photos", form, actor);
  };
  assert.equal((await post("/api/settings", settings, other)).status, 200);
  assert.equal((await cameraUpload(citizen, randomUUID())).status, 403);
  assert.equal((await cameraUpload(other, challenge)).status, 403);
  const captured = await cameraUpload(citizen, challenge);
  assert.equal(captured.status, 201);
  const { photo } = await captured.json();
  assert.equal(photo.source, "camera");
  assert.equal(photo.accuracy, 12);
  assert.equal((await cameraUpload(citizen, challenge)).status, 403);
  const prompt = await post("/api/intake/speak", { prompt: "locationRequired", language: "te-IN", externalConsent: "yes", demoConsent: "agreed" }, citizen);
  assert.equal(prompt.status, 200);
  assert.match(prompt.headers.get("content-type"), /^audio\//);
  const timing = { synthesis: prompt.headers.get("server-timing") };
  const warm = await post("/api/intake/speak", { prompt:"locationRequired", language:"te-IN", externalConsent:"yes", demoConsent:"agreed" }, citizen);
  timing.cachedSynthesis = warm.headers.get("server-timing");
  const rec = new FormData();
  for (const [key, value] of Object.entries({ purpose:"describe", language:"te-IN", micConsent:"yes", externalConsent:"yes", demoConsent:"agreed" })) rec.set(key,value);
  rec.set("audio", fixtureAudio, "fixture.wav");
  const stt = await post("/api/intake/transcribe", rec, citizen);
  assert.equal(stt.status, 200);
  timing.transcription = stt.headers.get("server-timing");
  const repeat = await post("/api/intake/transcribe", rec, citizen);
  assert.equal((await stt.json()).receipt, (await repeat.json()).receipt);
  assert.equal(repeat.headers.get("server-timing"), null);
  const analysis = await post("/api/intake/analyze", { language:"te-IN", transcript:"College building పక్కన Main Road మీద పెద్ద గుంత ఉంది.",
    externalConsent:"yes", demoConsent:"agreed" }, citizen);
  assert.equal(analysis.status, 200);
  assert.equal((await analysis.json()).analysis.category, "Roads");
  timing.analysis = analysis.headers.get("server-timing");
  const reverse = await post("/api/geocode", { lat:"12.96", lon:"77.60", consent:"yes", language:"en-IN" }, citizen);
  assert.equal(reverse.status, 200);
  const { results } = await reverse.json();
  assert.equal(results[0].city, "Bengaluru");
  assert.equal(results[0].locality, "");
  assert.ok(results[0].receipt);
  const sameReverse = await post("/api/geocode",{ lat:"12.96", lon:"77.60", consent:"yes", language:"en-IN" },citizen);
  assert.equal(sameReverse.status,200,"a repeat must use the owner-scoped cache before the rate limit");
  assert.equal((await sameReverse.json()).results[0].receipt,results[0].receipt);
  assert.equal(sameReverse.headers.get("server-timing"),null);
  await delay(510);
  const named = await post("/api/geocode",{ query:"IIT Gandhinagar, Gujarat, India", consent:"yes", language:"te-IN" },citizen);
  assert.equal(named.status,200);
  const namedCandidate = (await named.json()).results[0];
  assert.equal(namedCandidate.city,"Gandhinagar");
  assert.equal(namedCandidate.locality,"Palaj");
  assert.ok(namedCandidate.receipt);
  timing.geocoding = reverse.headers.get("server-timing");
  await delay(510);
  const lookup = () => post("/api/geocode",{query:"Synthetic transient district",consent:"yes",language:"en-IN"},citizen);
  assert.equal((await lookup()).status,502);
  await writeFile(join(scratch,"provider.jsonl.geo-ready"),"");
  await delay(510);
  assert.equal((await lookup()).status,200);
  for (const value of Object.values(timing)) assert.match(value, /dur=\d/);
  console.log("Mocked request timing samples in ms", timing);
  const created = await post("/api/reports", { ...input, ...placeFields, photoId: photo.id, selectedLanguage: "te-IN" }, citizen, { json: true });
  assert.equal(created.status, 201);
  const id = reportId((await created.json()).location);
  const { incident } = readIncident(id);
  const work = (method) => post("/api/tracking", { ...decision("work", incident), method }, officer, { json: true });
  assert.equal((await work("remote")).status, 409);
  assert.equal((await work("field")).status, 409);
  assert.equal((await work("more_evidence")).status, 200);
  assert.match(await page("/citizen?view=tracking", citizen), /Send additional evidence/);
  const res = await post("/api/photos/capture", { demoConsent: "agreed" }, citizen);
  const extra = await cameraUpload(citizen, (await res.json()).challenge);
  assert.equal(extra.status, 201);
  const extraId = (await extra.json()).photo.id;
  const fields = { action: "evidence", id, photoId: extraId, confirmed: "yes" };
  assert.equal((await post("/api/tracking", fields, other, { json: true })).status, 404);
  assert.equal((await post("/api/tracking", fields, citizen, { json: true })).status, 200);
  assert.equal((await post("/api/tracking", fields, citizen, { json: true })).status, 404);
  assert.match(await page(`/officer?incident=${incident}`, officer), /Additional citizen evidence/);
  assert.equal((await request(`/api/photos/${extraId}`, { headers: { Cookie: other } })).status, 404);
  assert.equal((await post("/api/tracking",{...decision("work",incident),method:"inspection",inspectionPhoto:"yes"},officer,{json:true})).status,200);
  await fieldWork(incident,"field_verification",{outcome:"inconclusive",requiredInspectionPhoto:true});
  assert.equal((await work("field")).status,409);
  assert.equal((await work("field_inconclusive")).status,200);
  assert.equal((await work("inspection")).status, 200);
  await fieldWork(incident,"field_verification",{outcome:"not_found"});
  assert.equal((await work("field")).status,409);
  assert.equal((await work("field_not_found")).status,200);
  assert.equal((await work("inspection")).status, 200);
  await fieldWork(incident,"field_verification");
  assert.equal((await work("field")).status, 200);
  const distinctPicture = new Blob([await sharp({ create: { width: 128, height: 96, channels: 3, background: "#20100a" } })
    .composite([{ input: Buffer.from('<svg width="128" height="96"><path fill="#afff91" d="M0 0h64v48H0zm64 48h64v48H64z"/></svg>') }])
    .png().toBuffer()], { type: "image/png" });
  const freshTicket = await post("/api/photos/capture", { demoConsent: "agreed" }, other);
  const fresh = await cameraUpload(other, (await freshTicket.json()).challenge, distinctPicture);
  assert.equal(fresh.status, 201);
  const freshId = (await fresh.json()).photo.id;
  const report = { ...input, ...placeFields, photoId: freshId, transcript: "A large pothole opened beside the school entrance. Synthetic transient assessment.", category: "Roads" };
  const assess = () => post(`/api/photos/${freshId}`, { action: "assess", consent: "yes", demoConsent: "agreed",
    description: report.transcript, category: report.category }, other, { json: true });
  assert.equal((await assess()).status,502);
  await writeFile(join(scratch,"provider.jsonl.vision-ready"),"");
  const assessed = await Promise.all([assess(),assess()]);
  assert.ok(assessed.every((response)=>response.status === 200));
  assert.ok(assessed.some((response)=>/^vision;dur=/.test(response.headers.get("server-timing") ?? "")));
  const calls = (await readFile(join(scratch,"provider.jsonl"),"utf8")).trim().split("\n").map(JSON.parse);
  assert.equal(calls.filter(({path})=>path === "vision").length,2);
  console.log("PASS owner-scoped address cache, Gemini request coalescing, and mocked Geoapify and Gemini failure/recovery");
  const saved = await post("/api/reports", report, other, { json: true });
  assert.equal(saved.status, 201);
  const remote = readIncident(reportId((await saved.json()).location)).incident;
  const move = (expected, stage) => post("/api/tracking",{...decision("stage",remote),expected,stage},officer,{json:true});
  assert.equal((await move("received","under_verification")).status,200);
  assert.equal((await post("/api/tracking", { ...decision("work", remote), method: "remote" }, officer, { json: true })).status, 200);
  assert.equal((await move("under_verification","assigned")).status,409);
  const check = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const prefs = check.prepare("SELECT interface_language, spoken_language, response_language, consent FROM experience_preferences ORDER BY rowid DESC LIMIT 1").get();
    assert.deepEqual([prefs.interface_language, prefs.spoken_language, prefs.response_language, ...JSON.parse(prefs.consent)],
      ["en-IN", "te-IN", "kn-IN", "camera", "location", "ai", "geocode", "vision"]);
    assert.equal(check.prepare("SELECT verification_method AS method FROM incident_work WHERE incident_id = ?").get(incident).method, "field");
    assert.deepEqual(check.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { check.close(); }
  const route = `/api/incidents/${remote}`;
  const jurisdiction = {action:"route",choice:"institution",reviewed:"yes",owner:"Synthetic Campus Estate Office",
    reason:"Fixture states the sample road is maintained by the campus estate office."};
  assert.match((await post(route,jurisdiction,officer)).headers.get("location"),/error=routingSource/);
  assert.match((await post(route,{...jurisdiction,source:"https://example.org/synthetic-campus-roads"},officer)).headers.get("location"),/saved=1/);
  assert.equal((await move("under_verification","assigned")).status,200);
  await fieldWork(remote,"resolution",{camera:true,officer});
  assert.equal((await move("work_completed","closed")).status,200);
  console.log("PASS independent preferences, mocked Telugu welcome and Gemini assessment, camera challenge enforcement, evidence follow-up, field and remote verification, and resolution team assignment");

  const owner = await demo("citizen");
  const viewer = await demo("citizen");
  for (const actor of [owner,viewer]) assert.equal((await post("/api/settings",settings,actor)).status,200);
  const uploadForComparison = async (actor, bytes, sharing) => {
    const issued = await post("/api/photos/capture", {demoConsent:"agreed"},actor);
    const response = await cameraUpload(actor,(await issued.json()).challenge,bytes,sharing);
    assert.equal(response.status,201);
    return (await response.json()).photo.id;
  };
  const site = {city:"Pune",state:"Maharashtra",district:"Pune",locality:"Synthetic campus",
    address:"Thistle Campus Gate 9, Ash Road",pin:{lat:18.53,lon:73.84}};
  const road = {...input,selectedLanguage:"en-IN",city:site.city,location:site.address,place:JSON.stringify(site),
    transcript:"Pothole 52 with a broken rim beside a stone speed breaker at Thistle Campus Gate 9.",
    category:"Roads",locationConfirmed:"yes"};
  const seedPhoto = await uploadForComparison(owner,fixturePhoto,{clusterCompare:"yes"});
  const base = await post("/api/reports",{...road,photoId:seedPhoto},owner,{json:true});
  assert.equal(base.status,201);
  const existing = readIncident(reportId((await base.json()).location)).incident;
  const without = await uploadForComparison(viewer,distinctPicture,{});
  const withConsent = await uploadForComparison(viewer,distinctPicture,{clusterCompare:"yes"});
  const compare = async (photoId) => (await post("/api/triage",{...road,photoId},viewer)).json();
  const unconsented = await compare(without);
  assert.equal(unconsented.candidates[0].quality,"probable");
  assert.equal(unconsented.candidates[0].photoComparison,"unavailable");
  const compareMatch = await compare(withConsent);
  assert.equal(compareMatch.candidates[0].photoComparison,"mismatch");
  assert.equal(compareMatch.candidates[0].quality,"review");
  assert.equal(compareMatch.candidates[0].preview,undefined);
  assert.equal((await request(`/api/triage/photo/${existing}?receipt=${compareMatch.receipt}`,
    {headers:{Cookie:viewer}})).status,404);
  assert.equal((await compare(withConsent)).candidates[0].photoComparison,"mismatch");
  const log = (await readFile(join(scratch,"provider.jsonl"),"utf8")).trim().split("\n").map(JSON.parse);
  assert.equal(log.filter((entry)=>entry.path === "cluster-vision").length,1);
  const blocked = await post("/api/reports",{...road,photoId:withConsent,triageReceipt:compareMatch.receipt,
    clusterTarget:existing,clusterDecision:"same"},viewer,{json:true});
  assert.equal(blocked.status,409);
  console.log("PASS consented Gemini duplicate comparison, cached mismatch downgrade, private preview and guarded linking");
}

async function sharedWorkflow(officer) {
  const origin = await demo("citizen");
  const same = await demo("citizen");
  const different = await demo("citizen");
  const unsure = await demo("citizen");
  const reject = await demo("citizen");
  const location = {
    city: "Hyderabad", state: "Telangana", district: "Hyderabad", locality: "Ameerpet",
    address: "Sapphire Library Gate 7, Camellia Street", pin: { lat: 17.4371, lon: 78.4482 },
  };
  const basic = {
    ...input, city: location.city, location: location.address, place: JSON.stringify(location), locationConfirmed: "yes",
    selectedLanguage: "en-IN", transcript: "Water is leaking from pipe 12 outside Sapphire Library Gate 7 on Camellia Street.",
    title: "Broken supply pipe by the library",
  };
  const attach = async (actor, fields = {}) => {
    const photoId = (await stage(actor, actor === origin ? { handlingConsent:"yes", clusterShare:"yes" } : {})).id;
    return { ...basic, photoId, submissionKey: randomUUID(), ...fields };
  };
  const preview = async (actor, fields) => {
    const response = await post("/api/triage", fields, actor, { json: true });
    assert.equal(response.status, 200, "preflight");
    return response.json();
  };
  const submit = (actor, fields) => post("/api/reports", fields, actor, { json: true });
  const state = (report) => {
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      return db.prepare(`SELECT i.id AS incident, i.public_ticket AS ticket, i.status, i.authority_mapping_id AS assigned,
        l.state AS linkState, p.id AS photo, r.reporter_id AS reporter, q.choice AS request, q.reason,
        (SELECT count(*) FROM reports WHERE incident_id = i.id) AS voices
        FROM reports r JOIN incidents i ON i.id = r.incident_id LEFT JOIN report_links l ON l.report_id = r.id
        LEFT JOIN staged_and_submitted_photos p ON p.report_id = r.id LEFT JOIN report_route_requests q ON q.report_id = r.id
        WHERE r.id = ?`).get(report);
    } finally { db.close(); }
  };
  const confirmedReview = { reason: "Officer checked the synthetic assets and location.", reviewed: "yes" };
  const base = await attach(origin);
  const sameFields = await attach(same, {
    transcript: "కామెలియా వీధిలో సఫైర్ లైబ్రరీ గేటు 7 బయట పైపు 12 నుంచి నీరు కారుతోంది.", language: "te-IN", title: "పైపు లీక్",
    analysisReceipt: randomUUID(),
  });
  const seed = new DatabaseSync(dbPath);
  try {
    const { user_id } = seed.prepare("SELECT user_id FROM sessions WHERE token_hash = ?").get(hash(same.split("=")[1]));
    const analysis = { title: sameFields.title, category: "Water supply", summary: "Synthetic report", needsClarification: false,
      clues: [], translation: "Pipe 12 is leaking water by Sapphire Library gate 7 on Camellia Street.", translationUnavailable: false, source: "sarvam" };
    seed.prepare("INSERT INTO intake_results VALUES (?, ?, 'analysis', ?, ?, ?)")
      .run(sameFields.analysisReceipt, user_id, hash(JSON.stringify([sameFields.transcript, sameFields.language, sameFields.city, sameFields.location])),
        JSON.stringify(analysis), Date.now() + 120_000);
  } finally { seed.close(); }

  const previouslyEmpty = await preview(same, sameFields);
  const initial = await preview(origin, base);
  assert.equal(initial.candidates.length, 0);
  assert.deepEqual(initial.direction.options, ["hyd-hmwssb"]);
  const firstBody = { ...base, triageReceipt: initial.receipt };
  const [a, b] = await Promise.all([submit(origin, firstBody), submit(origin, firstBody)]);
  assert.deepEqual([a.status, b.status].sort(), [200, 201]);
  const [firstResult, replay] = await Promise.all([a.json(), b.json()]);
  assert.equal(firstResult.location, replay.location);
  const id = reportId(firstResult.location);
  const original = state(id);
  assert.equal(original.voices, 1);
  const changed = await submit(origin, { ...firstBody, title: "Changed replay" });
  assert.equal(changed.status, 409);
  assert.equal((await changed.json()).error, "submissionConflict");
  const stale = await submit(same, { ...sameFields, triageReceipt: previouslyEmpty.receipt, clusterDecision: "new" });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error, "triageRequired");

  const match = await preview(same, sameFields);
  assert.equal(match.semantics, "off");
  assert.equal(match.candidates[0].quality, "probable");
  assert.equal(match.candidates[0].method, "text");
  assert.equal(match.candidates[0].ticket, original.ticket);
  assert.equal(match.candidates[0].reportCount, 1);
  assert.equal(match.candidates[0].estimatedResolution, null);
  assert.equal(match.candidates[0].title,"Water pipeline leakage");
  assert.equal(match.candidates[0].photoComparison,"exact_reuse");
  assert.equal(match.candidates[0].preview,true);
  assert.doesNotMatch(JSON.stringify(match.candidates), /Sapphire|Library|Broken supply pipe|transcript|reporter|coordinates/i);
  const candidatePhoto = `/api/triage/photo/${original.incident}?receipt=${match.receipt}`;
  const authorized = await request(candidatePhoto,{headers:{Cookie:same}});
  assert.equal(authorized.status,200);
  assert.equal(authorized.headers.get("cache-control"),"private, no-store");
  const derivative = await sharp(Buffer.from(await authorized.arrayBuffer())).metadata();
  assert.equal(derivative.exif,undefined);
  assert.ok(derivative.width <= 320);
  assert.equal((await request(candidatePhoto,{headers:{Cookie:different}})).status,404);
  assert.equal((await request(`/api/triage/photo/${original.incident}`,{headers:{Cookie:same}})).status,404);
  assert.equal((await request(`/api/triage/photo/${original.photo}?receipt=${match.receipt}`,{headers:{Cookie:same}})).status,404);
  assert.equal((await submit(same, { ...sameFields, clusterDecision: "same", clusterTarget: original.incident })).status, 409);
  const choices = { triageReceipt: match.receipt, clusterDecision: "same", clusterTarget: original.incident };
  assert.equal((await submit(same, { ...sameFields, ...choices, photoId: "" })).status, 422);
  const second = await submit(same, { ...sameFields, ...choices });
  assert.equal(second.status, 201);
  const linked = reportId((await second.json()).location);
  assert.equal(state(linked).incident, original.incident);
  assert.equal(state(linked).voices, 2);
  assert.equal((await request(candidatePhoto,{headers:{Cookie:same}})).status,404);
  const consentDb = new DatabaseSync(dbPath,{readOnly:true});
  try {
    const readShare = consentDb.prepare("SELECT field_share,cluster_share,cluster_compare FROM staged_and_submitted_photos WHERE report_id=?");
    assert.deepEqual({...readShare.get(id)},{field_share:1,cluster_share:1,cluster_compare:0});
    assert.deepEqual({...readShare.get(linked)},{field_share:0,cluster_share:0,cluster_compare:0});
  } finally { consentDb.close(); }
  assert.notEqual(state(linked).photo, original.photo);
  assert.equal((await request(`/api/photos/${original.photo}`, { headers: { Cookie: same } })).status, 404);

  const secondTry = await attach(same, { transcript: basic.transcript });
  const duplicate = await preview(same, secondTry);
  const duplicateSubmit = await submit(same, { ...secondTry, triageReceipt: duplicate.receipt, clusterDecision: "same", clusterTarget: original.incident });
  assert.equal(duplicateSubmit.status, 409);
  assert.equal((await duplicateSubmit.json()).error, "alreadyLinked");

  const reply = "Synthetic private message to the first citizen.";
  const update = { estimate: "2026-12-20" };
  assert.match((await post("/api/tracking", { ...decision("stage", original.incident), expected: "received", stage: "under_verification" }, officer)).headers.get("location"), /saved=1/);
  assert.match((await post("/api/tracking", { ...decision("estimate", original.incident), ...update }, officer)).headers.get("location"), /saved=1/);
  assert.equal((await post("/api/messages", { scope: "private", target: id, body: reply, language: "en-IN",
    confirmed: "yes", nonce: randomUUID() }, officer)).status, 201);
  const firstPage = await page("/citizen", origin);
  const secondPage = await page("/citizen", `${same}; vaanisetu_language=en-IN`);
  assert.match(firstPage, new RegExp(original.ticket));
  assert.match(secondPage, new RegExp(original.ticket));
  assert.match(secondPage, /Shared status history/);
  assert.match(secondPage, /Under verification/);
  assert.match(secondPage, /estimated resolution date/);
  assert.ok(firstPage.includes(reply));
  assert.ok(!secondPage.includes(reply));
  assert.ok(!secondPage.includes(basic.transcript));
  assert.ok(!secondPage.includes(basic.title));
  console.log("PASS concurrent replay, stale-preflight protection, scoped duplicate photo previews, explicit multilingual shared linking, per-report evidence and private replies");

  const fields = await attach(different, { title: "A different pipe at the library" });
  const choice = await preview(different, fields);
  assert.equal(choice.direction.proposed, null);
  assert.ok(choice.direction.flags.includes("photo"));
  assert.equal(choice.candidates[0].estimatedResolution, update.estimate);
  const declined = await submit(different, { ...fields, triageReceipt: choice.receipt, clusterDecision: "different", clusterTarget: original.incident,
    routeChoice: "manual", routeReason: "Citizen asks to check a private service line." });
  assert.equal(declined.status, 201);
  const separate = reportId((await declined.json()).location);
  assert.notEqual(state(separate).ticket, original.ticket);
  assert.equal(state(separate).request, "manual");

  const uncertain = async (actor) => {
    const fields = await attach(actor);
    const found = await preview(actor, fields);
    assert.ok(found.candidates.some((row) => row.id === original.incident));
    const response = await submit(actor, { ...fields, triageReceipt: found.receipt, clusterDecision: "review", clusterTarget: original.incident });
    assert.equal(response.status, 201);
    return reportId((await response.json()).location);
  };
  const pending = await uncertain(unsure);
  const provisional = state(pending).ticket;
  assert.equal(state(pending).linkState, "pending");
  assert.notEqual(provisional, original.ticket);
  const pendingPath = `/api/incidents/${pending}`;
  assert.match((await post(pendingPath, { action: "confirm", ...confirmedReview }, unsure)).headers.get("location"), /role=officer/);
  assert.match((await post(pendingPath, { action: "confirm", reviewed: "yes" }, officer)).headers.get("location"), /error=reason/);
  assert.match((await post(pendingPath, { action: "confirm", ...confirmedReview }, officer)).headers.get("location"), /saved=1/);
  assert.equal(state(pending).ticket, original.ticket);
  assert.equal(state(pending).status, "reviewing");
  assert.equal(state(pending).voices, 3);
  assert.match((await post(pendingPath, { action: "separate", ...confirmedReview }, officer)).headers.get("location"), /saved=1/);
  assert.equal(state(pending).ticket, provisional);
  assert.equal(state(pending).linkState, "separated");
  assert.equal(state(id).voices, 2);

  const another = await uncertain(reject);
  const unlinked = state(another).ticket;
  assert.match((await post(`/api/incidents/${another}`, { action: "reject", ...confirmedReview }, officer)).headers.get("location"), /saved=1/);
  assert.equal(state(another).ticket, unlinked);
  assert.equal(state(another).linkState, "rejected");

  const route = `/api/incidents/${original.incident}`;
  assert.match((await post(route, { action: "route", choice: "del-djb", ...confirmedReview }, officer)).headers.get("location"), /error=invalid/);
  assert.match((await post(route, { action: "route", choice: "hyd-hmwssb", ...confirmedReview }, officer)).headers.get("location"), /saved=1/);
  assert.equal(state(id).assigned, "hyd-hmwssb");
  assert.match((await post(route, { action: "route", choice: "manual", ...confirmedReview }, officer)).headers.get("location"), /saved=1/);
  assert.equal(state(id).assigned, null);

  const queue = (await Promise.all([original.incident, state(separate).incident, state(pending).incident, state(another).incident]
    .map((incident) => page(`/officer?incident=${incident}`, officer)))).join(" ");
  for (const item of ["Incident queue", "Incident audit history", "Officer confirmed link", "Officer separated reports",
    "Officer rejected link", "Officer routing decision", "Citizen asks to check a private service line.", "Hyderabad Metropolitan Water Supply"]) {
    assert.ok(queue.includes(item), item);
  }
  const auditDb = new DatabaseSync(dbPath);
  try {
    assert.throws(() => auditDb.prepare("UPDATE incident_events SET reason = 'tampered' WHERE incident_id = ?").run(original.incident), /immutable/);
    assert.throws(() => auditDb.prepare("UPDATE incidents SET public_ticket = 'tampered' WHERE id = ?").run(original.incident), /immutable/);
    assert.equal(auditDb.prepare("SELECT count(*) AS total FROM subscriptions WHERE incident_id = ?").get(original.incident).total, 2);
    assert.deepEqual(auditDb.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { auditDb.close(); }
  console.log("PASS citizen distinct/unsure choices, officer confirm/reject/reverse, immutable audit, suspicious evidence and routing correction");
}

async function scopedRouting(officer) {
  const citizen = await demo("citizen");
  const address = "Rajiv Chowk Metro Station";
  const place = { state: "Delhi", district: "New Delhi", city: "New Delhi", locality: "Connaught Place",
    address, pin: { lat: 28.6328, lon: 77.2197 } };
  const data = await sharp(randomBytes(96 * 96 * 3), { raw: { width: 96, height: 96, channels: 3 } }).png().toBuffer();
  const photoResponse = await upload(citizen, new Blob([data], { type: "image/png" }));
  assert.equal(photoResponse.status, 201);
  const { photo } = await photoResponse.json();
  const receipt = randomUUID();

  // Simulate a precise result from a trusted geocoder, without network calls.
  const sqlite = new DatabaseSync(dbPath);
  try {
    const user = sqlite.prepare("SELECT user_id FROM sessions WHERE token_hash = ?").get(hash(citizen.split("=")[1]));
    const digest = hash(JSON.stringify([address, place.city, place.locality, place.state, place.district, place.pin.lat, place.pin.lon]));
    sqlite.prepare("INSERT INTO phase4_receipts VALUES (?, ?, 'place', ?, ?, ?)")
      .run(receipt, user.user_id, digest, JSON.stringify({ source: "Geoapify", type: "amenity", feature: address }), Date.now() + 60_000);
  } finally { sqlite.close(); }

  const fields = { ...input, city: place.city, location: address, place: JSON.stringify(place), category: "Metro",
    selectedLanguage: "en-IN", transcript: "A Metro platform display is blank at Rajiv Chowk Metro Station.",
    locationConfirmed: "yes", locationReceipt: receipt, photoId: photo.id };
  const modified = await post("/api/triage", { ...fields, place: JSON.stringify({ ...place, pin: { ...place.pin, lon: 77.2 } }) }, citizen);
  assert.equal(modified.status, 200);
  const edited = await modified.json();
  assert.equal(edited.direction.proposed, null);
  assert.ok(edited.direction.flags.includes("address"));

  const preflight = await post("/api/triage", fields, citizen);
  assert.equal(preflight.status, 200);
  const preview = await preflight.json();
  assert.equal(preview.direction.proposed, "del-dmrc");
  const result = await post("/api/reports", { ...fields, triageReceipt: preview.receipt }, citizen, { json: true });
  assert.equal(result.status, 201);
  const id = reportId((await result.json()).location);
  const check = new DatabaseSync(dbPath, { readOnly: true });
  try {
    assert.deepEqual({ ...check.prepare(`SELECT routing_status AS routing, authority_mapping_id AS assigned
      FROM incidents WHERE id = (SELECT incident_id FROM reports WHERE id = ?)`).get(id) }, { routing: "manual_review", assigned: null });
    assert.equal(check.prepare("SELECT value FROM incident_events WHERE kind = 'routing_proposal' AND report_id = ?").get(id).value, "del-dmrc");
  } finally { check.close(); }
  const queue = (await page(`/officer?incident=${readIncident(id).incident}`, officer)).replaceAll("<!-- -->", "");
  assert.ok(queue.includes("Suggested · Delhi Metro Rail Corporation"));
  console.log("PASS precise geocoder receipt proposes a scoped Metro authority, edited pins defer, and final assignment stays with the officer");
}
