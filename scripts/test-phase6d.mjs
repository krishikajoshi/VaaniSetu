import "./source-imports.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const { extractSpokenAddress } = await import("../src/lib/location/spoken.ts");
const { interpretOfficerAction, officerIntent } = await import("../src/lib/track/officer-intent.ts");
const { migrations } = await import("../src/lib/db/schema.ts");

test("complete Telugu transcript retains the named landmark from the second sentence", () => {
  const text = "ఇది మా కాలేజ్ దగ్గర గుజరాత్‌లో జరిగింది. మా కాలేజ్ పేరు ఐఐటీ గాంధీనగర్, గుజరాత్‌లో ఉంది.";
  assert.deepEqual(extractSpokenAddress(text,false),{address:"IIT Gandhinagar",city:"Gandhinagar",state:"Gujarat",locality:"",
    query:"IIT Gandhinagar, Gujarat, India"});
  assert.equal(extractSpokenAddress("ఇది మా కాలేజ్ దగ్గర గుజరాత్‌లో జరిగింది."),null);
  assert.equal(extractSpokenAddress("మా కాలేజ్ పేరు ఐఐటీ గాంధీనగర్ లేదా ఐఐటీ ముంబై."),null);
  assert.equal(extractSpokenAddress("The road is damaged by the school. The school name is Synthetic Public Academy, Gujarat.",false)?.query,
    "Synthetic Public Academy, Gujarat, India");
});

test("matches spoken inspection requests across the seven languages and gates confirmation on a submitted outcome", () => {
  const requests = [
    "We are sending people to check the pothole and we'll observe and we'll update it to you.",
    "Field verification team will go and check if there is a pothole there in that exact location or not, then we'll proceed with the issue.",
    "टीम मौके पर जाकर गड्ढे की जाँच करेगी।",
    "బృందం స్థలానికి వెళ్లి గుంతను తనిఖీ చేస్తుంది.",
    "ತಂಡವು ಸ್ಥಳ ಪರಿಶೀಲನೆ ನಡೆಸುತ್ತದೆ.",
    "குழு கள ஆய்வு செய்யும்.",
    "ટીમ સ્થળ પર જઈને તપાસ કરશે.",
    "पथक स्थळाची तपासणी करेल.",
  ];
  for (const value of requests) assert.deepEqual(interpretOfficerAction(value,["inspection"]),{intent:"inspection",notice:""});
  const findings = "The pothole is existing there, the team sent me the update, and they'll solve it today.";
  const blocked = interpretOfficerAction(findings,["inspection"]);
  assert.equal(blocked.intent,null);
  assert.match(blocked.notice,/inspection approval needs a submitted report/);
  assert.deepEqual(interpretOfficerAction(findings,["field"],"confirmed"),{intent:"field",notice:""});
  assert.ok(interpretOfficerAction(findings,["field_inconclusive"],"inconclusive").notice);
  assert.equal(officerIntent("The repair crew will complete the work today."),null);
  assert.equal(officerIntent("The team did not find a pothole."),"field_not_found");
});

test("Phase 6D migration preserves v8 cases, audit and prior work without manufacturing a team report", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const migration of migrations.slice(0,8)) db.exec(migration);
    const now = "2026-11-29T05:00:00Z";
    db.prepare(`INSERT INTO incidents(id,city,status,routing_status,created_at,updated_at,public_ticket,operational_status,verification)
      VALUES ('case','Mysuru','reviewing','manual_review',?,?,'VS-SYNTH','under_verification','reviewed')`).run(now,now);
    db.prepare("INSERT INTO incident_work(incident_id,verification_method,updated_at) VALUES ('case','field',?)").run(now);
    db.prepare("INSERT INTO incident_events(incident_id,occurred_at,kind,value) VALUES ('case',?,'inspection_outcome','confirmed')").run(now);
    db.exec(migrations[8]);
    db.prepare("INSERT INTO users(id,role,display_name,created_at) VALUES ('officer','officer','Synthetic test officer',?)").run(now);
    db.prepare(`INSERT INTO field_assignments(id,incident_id,team,status,assigned_by,assigned_at,instructions)
      VALUES ('team-task','case','resolution','assigned','officer',?,'Synthetic assignment')`).run(now);
    db.prepare(`INSERT INTO messages(id,incident_id,author_id,language,body,created_at)
      VALUES ('old-progress','case','officer','en-IN','Synthetic old progress',?)`).run(now);
    db.prepare("INSERT INTO field_updates VALUES ('old-progress','team-task')").run();
    db.exec(migrations[9]);
    assert.equal(db.prepare("SELECT verification_method AS method FROM incident_work").get().method,"field");
    assert.equal(db.prepare("SELECT value FROM incident_events").get().value,"confirmed");
    assert.equal(db.prepare("SELECT count(*) AS n FROM field_reports").get().n,0);
    assert.equal(db.prepare("SELECT nonce FROM field_updates WHERE message_id='old-progress'").get().nonce,null);
    assert.ok(db.prepare("PRAGMA table_info(staged_and_submitted_photos)").all().some((column)=>column.name === "field_share" && column.dflt_value === "0"));
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  } finally { db.close(); }
});
