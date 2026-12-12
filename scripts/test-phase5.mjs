import "./source-imports.mjs";
import assert from "node:assert/strict";
import test from "node:test";

const { languages } = await import("../src/lib/domain.ts");
const { feedbackAllowed, transitions, legacyStatus, legacyStages, estimateDate, stages } = await import("../src/lib/track/policy.ts");
const { trackingCopy } = await import("../src/lib/track/copy.ts");
const { statusAnswer } = await import("../src/lib/track/status.ts");
const { audioResponse } = await import("../src/lib/http.ts");

const noRoute = { jurisdiction: false, team: false };
const ready = { jurisdiction: true, team: true };

test("lifecycle requires verification, ownership, team assignment and completion", () => {
  assert.deepEqual(transitions("received", "pending", noRoute), ["under_verification"]);
  assert.deepEqual(transitions("under_verification", "pending", ready), []);
  assert.deepEqual(transitions("under_verification", "reviewed", noRoute), []);
  assert.deepEqual(transitions("under_verification", "reviewed", ready), ["assigned"]);
  assert.deepEqual(transitions("assigned", "reviewed", noRoute), ["under_verification"]);
  assert.deepEqual(transitions("in_progress", "reviewed", ready), ["work_completed", "under_verification"]);
  assert.deepEqual(transitions("work_completed", "follow_up", ready), ["under_verification"]);
});

test("eligible closure requires an officer transition and no citizen confirmation", () => {
  assert.ok(!transitions("in_progress", "reviewed", ready).includes("closed"));
  assert.ok(transitions("work_completed", "reviewed", ready).includes("closed"));
  assert.ok(!transitions("work_completed", "reviewed", noRoute).includes("closed"));
  assert.deepEqual(transitions("closed", "reviewed", ready), []);
  assert.equal(feedbackAllowed(), false);
});

test("legacy status projections preserve closed and active clustering boundaries", () => {
  assert.deepEqual(legacyStages, { received: "received", reviewing: "under_verification", resolved: "closed" });
  assert.equal(legacyStatus("closed"), "resolved");
  for (const value of ["assigned", "in_progress", "work_completed", "reopened"]) assert.equal(legacyStatus(value), "reviewing");
});

test("all seven tracking locales cover statuses, feedback, playback and notifications", () => {
  const base = trackingCopy("en-IN");
  for (const { code } of languages) {
    const locale = trackingCopy(code);
    assert.deepEqual(Object.keys(locale), Object.keys(base));
    assert.ok(Object.values(locale).every((entry) => entry.length > 0));
    if (code !== "en-IN") for (const key of stages) assert.notEqual(locale[key], base[key]);
  }
});

test("status replies are constructed from stored fields and omit an unset date", () => {
  const facts = { ticket: "VS-TEST", stage: "assigned", verification: "reviewed", assignment: null, proposed: null, estimate: null, deskAssigned: 1 };
  const text = statusAnswer(facts, "en-IN");
  assert.match(text, /Assigned.*Simulated officer desk/);
  assert.doesNotMatch(text, /estimated|deadline/i);
  assert.match(statusAnswer({ ...facts, estimate: "2026-12-20" }, "en-IN"), /estimated resolution date.*20 Dec 2026/i);
  const hindi = statusAnswer(facts, "hi-IN");
  assert.match(hindi, /सौंपा गया/);
  assert.doesNotMatch(hindi, /Assigned/);
  assert.ok(!estimateDate("2026-02-30"));
  assert.ok(estimateDate("2026-12-20"));
});

test("private audio supports byte ranges and rejects invalid ranges for mobile playback", async () => {
  const mp3 = new Uint8Array([255, 251, 144, 0, 8, 1, 2, 3]);
  const full = audioResponse(mp3, "audio/mpeg");
  assert.equal(full.headers.get("cache-control"), "private, no-store");
  assert.equal(full.headers.get("content-type"), "audio/mpeg");
  const partial = audioResponse(mp3, "audio/mpeg", "bytes=0-1");
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get("content-range"), "bytes 0-1/8");
  assert.deepEqual(new Uint8Array(await partial.arrayBuffer()), mp3.subarray(0, 2));
  assert.equal(audioResponse(mp3, "audio/mpeg", "bytes=99-100").status, 416);
});
