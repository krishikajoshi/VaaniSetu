import "./source-imports.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const { formatIndiaDate } = await import("../src/lib/date.ts");
const { officerIntent } = await import("../src/lib/track/officer-intent.ts");
const { classifyComplaint, groundAnalysis } = await import("../src/lib/intake/details.ts");
const { evidenceDecision } = await import("../src/lib/verify/policy.ts");
const { spokenAddress } = await import("../src/lib/location/spoken.ts");
const { missingLocationFields } = await import("../src/lib/location/validation.ts");
const { proposeRoute } = await import("../src/lib/routing/route.ts");
const { migrations } = await import("../src/lib/db/schema.ts");

test("IST timestamps use fixed calendar, casing and day rollover across server and client", () => {
  assert.equal(formatIndiaDate("2026-11-29T05:28:00Z", "en-IN", true), "29 Nov 2026, 10:58 AM");
  assert.equal(formatIndiaDate("2026-11-29T23:00:00Z", "en-IN", true), "30 Nov 2026, 4:30 AM");
  assert.equal(formatIndiaDate("2026-11-29T05:28:00Z", "te-IN", true), "29/11/2026, 10:58");
});

test("officer intent interprets requested actions without inventing a transition", () => {
  assert.equal(officerIntent("The photograph looks suspicious. Send a team to verify the location."), "inspection");
  assert.equal(officerIntent("The field verification team confirmed the issue."), "field");
  assert.equal(officerIntent("The field inspection was inconclusive."), "field_inconclusive");
  assert.equal(officerIntent("Assign the appropriate resolution team."), "assigned");
  assert.equal(officerIntent("Repair work has started."), "in_progress");
  assert.equal(officerIntent("The work is completed. Close the case and notify the citizen."), "closed");
  assert.equal(officerIntent("Do not close the case."), null);
  assert.equal(officerIntent("పని పూర్తయింది"), "work_completed");
  assert.equal(officerIntent("Can I see the latest update?"), null);
});

test("spoken context, insufficient locality, and private jurisdiction are handled conservatively", () => {
  assert.equal(spokenAddress("గాంధీనగర్‌లో IIT గాంధీనగర్ hostel areaలో జరిగింది."), "IIT Gandhinagar hostel area, Gandhinagar");
  const place = { address: "Gate of synthetic campus", city: "Bengaluru", state: "Karnataka", district: "Bengaluru Urban",
    locality: "", pin: { lat: 12.9, lon: 77.6 }, gps: { status: "manual" } };
  assert.deepEqual(missingLocationFields(place, false), ["locality"]);
  assert.deepEqual(missingLocationFields(place, true), []);
  const result = proposeRoute(place, "Water supply", { source: "Geoapify", feature: "Gate", type: "street" }, [],
    "A marked BWSSB pipe leaks within the private campus");
  assert.equal(result.proposed, null);
  assert.ok(result.flags.includes("institution"));
});

test("pit classification follows the mixed-language complaint and contradictory photos cannot verify it", () => {
  assert.equal(classifyComplaint("There is a pit beside the college building near a named Road").category, "Public infrastructure");
  const oldSuggestion = { category: "Water supply", translation: "A pit beside a college building", needsClarification: false };
  assert.equal(groundAnalysis({ transcript: "There is a pit beside the college building near Synthetic Station Road, Bengaluru." },
    oldSuggestion).category, "Public infrastructure");
  assert.equal(classifyComplaint("Main Road మీద పెద్ద గుంత ఉంది").category, "Roads");
  assert.equal(classifyComplaint("Water pipe is leaking and there is a pothole").ambiguous, true);
  assert.equal(classifyComplaint("Something is wrong").category, null);
  const evidence = { source: "camera", vision: "assessed", photoLocation: "consistent", assessment: {
    visibleIssue: "observed", quality: "usable", relevance: "possibly_unrelated", categoryMatch: "possibly_inconsistent",
    watermark: "possible_indicator",
  } };
  assert.equal(evidenceDecision("Roads", evidence).eligible, false);
  assert.equal(evidenceDecision("Roads", evidence).suspicious, true);
  assert.equal(evidenceDecision("Water supply", {
    ...evidence, assessment: { visibleIssue: "observed", relevance: "related", categoryMatch: "consistent", quality: "usable" },
  }, "Intermittent water supply").insufficient, true);
});

test("migration preserves prior confirmations and audit history while retiring the waiting stage", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const migration of migrations.slice(0, 7)) db.exec(migration);
    const now = "2026-11-29T05:00:00Z";
    db.prepare("INSERT INTO users(id,role,display_name,created_at) VALUES ('citizen','citizen','Synthetic fixture',?)").run(now);
    db.prepare(`INSERT INTO incidents(id,city,status,routing_status,created_at,updated_at,public_ticket,operational_status,verification)
      VALUES ('case','Mysuru','resolved','manual_review',?,?,'VS-SYNTH','awaiting_confirmation','reviewed')`).run(now, now);
    db.prepare("INSERT INTO reports(id,incident_id,reporter_id,language,transcript,created_at) VALUES ('report','case','citizen','en-IN','Synthetic text',?)").run(now);
    db.prepare("INSERT INTO resolution_feedback(incident_id,report_id,citizen_id,cycle,action,language,body,created_at,id,nonce,fingerprint) VALUES ('case','report','citizen',1,'confirm','en-IN','',?,'history','nonce','hash')").run(now);
    db.prepare("INSERT INTO incident_events(incident_id,occurred_at,kind,value) VALUES ('case',?,'lifecycle','awaiting_confirmation')").run(now);
    db.exec(migrations[7]);
    assert.equal(db.prepare("SELECT operational_status FROM incidents WHERE id='case'").get().operational_status, "in_progress");
    assert.equal(db.prepare("SELECT completed_at FROM incident_work WHERE incident_id='case'").get().completed_at, now);
    assert.equal(db.prepare("SELECT action FROM resolution_feedback WHERE id='history'").get().action, "confirm");
    assert.equal(db.prepare("SELECT value FROM incident_events WHERE incident_id='case'").get().value, "awaiting_confirmation");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});
