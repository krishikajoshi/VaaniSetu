import "./source-imports.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const { matchPolicy, rankIncident } = await import("../src/lib/cluster/match.ts");
const { compareClusterPhotos } = await import("../src/lib/cluster/visual.ts");
const { createGeminiVision } = await import("../src/lib/verify/vision.ts");
const { interpretOfficerAction, requestsInspectionPhoto } = await import("../src/lib/track/officer-intent.ts");
const { statusReply } = await import("../src/lib/track/status.ts");
const { trackingDate } = await import("../src/lib/track/copy.ts");
const { migrations } = await import("../src/lib/db/schema.ts");

test("a specific cross-language road defect matches at the same pin; separated or contradictory road defects do not link", () => {
  const now = Date.now();
  const place = { city:"Gandhinagar", district:"Gandhinagar", state:"Gujarat", locality:"Synthetic campus",
    address:"Bluebird Campus Gate 2, Teak Road", pin:{lat:23.22,lon:72.65} };
  const body = "Pothole 32 has a jagged edge beside the striped speed breaker outside Bluebird Campus Gate 2.";
  const draft = {place,category:"Roads",language:"te-IN",transcript:"క్యాంపస్ గేటు దగ్గర రోడ్డు గుంత",translation:body};
  const prior = {...draft,language:"en-IN",transcript:body,translation:null,id:"case",reportId:"report",ticket:"VS-DEMO",
    status:"received",reportCount:1,estimatedResolution:null,activeAt:new Date(now).toISOString(),reportedAt:new Date(now).toISOString()};
  const compare = (overrides = {}, opinion) => rankIncident(draft,{...prior,...overrides},matchPolicy({}),now,opinion);
  assert.equal(compare().candidate.quality,"probable");
  assert.equal(compare({pinAccuracy:60}).candidate.quality,"review");
  assert.equal(compare({place:{...place,pin:{...place.pin,lat:23.2205}}},"similar").candidate.quality,"review");
  assert.equal(compare({place:{...place,pin:{...place.pin,lat:23.2212}}},"similar"),null);
  assert.equal(compare({transcript:body.replace("32","33")},"similar"),null);
  assert.equal(compare({stage:"closed"}),null);
});

test("photo comparison handles reuse, cached concurrent calls, and structured Gemini outcomes", async () => {
  const first = {hash:"first",bytes:new Uint8Array([1])};
  let calls = 0;
  const budgets = () => true;
  const adapter = (outcome) => createGeminiVision("synthetic", async (_url, request) => {
    calls++;
    const { contents } = JSON.parse(request.body);
    assert.equal(contents[0].parts.filter((p)=>p.inlineData?.mimeType === "image/jpeg").length,2);
    return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({outcome})}]}}]});
  });
  assert.equal(await compareClusterPhotos(adapter("match"),"Roads",first,first,budgets),"exact_reuse");
  assert.equal(calls,0);
  for (const outcome of ["match","mismatch","inconclusive","unvalidated"]) {
    const second = {hash:outcome,bytes:new Uint8Array([2])};
    const provider = adapter(outcome);
    const expected = outcome === "unvalidated" ? "unavailable" : outcome;
    assert.deepEqual(await Promise.all([
      compareClusterPhotos(provider,"Roads",first,second,budgets),
      compareClusterPhotos(provider,"Roads",second,first,budgets),
    ]),[expected,expected]);
  }
  assert.equal(calls,4);
  assert.equal(await compareClusterPhotos(null,"Roads",first,{...first,hash:"keyless"},budgets),"unavailable");
  assert.equal(await compareClusterPhotos(adapter("match"),"Roads",first,{...first,hash:"no-budget"},()=>false),"unavailable");
  assert.equal(calls,4);
});

test("officer suggestions prioritize explicit closure over historical review and respect negation and current stage", () => {
  const closing = ["under_verification","closed"];
  assert.equal(interpretOfficerAction("I have reviewed the original complaint, inspection photograph and completion photograph. I approve the completed work and want to close this ticket.",closing).intent,"closed");
  assert.equal(interpretOfficerAction("Do not close this ticket. The repair evidence is insufficient.",closing).intent,"under_verification");
  assert.equal(interpretOfficerAction("The first officer arranged physical verification.",closing).intent,null);
  assert.equal(interpretOfficerAction("Please do a physical verification.",["inspection","more_evidence"]).intent,"inspection");
  assert.equal(interpretOfficerAction("I cannot confirm the incident from this photograph. Assign a field verification team.",["inspection","more_evidence"]).intent,"inspection");
  assert.equal(interpretOfficerAction("Assign a field verification team.",["under_verification"],null,"in_progress").intent,null);
  assert.equal(requestsInspectionPhoto("Submit findings with fresh photograph evidence."),true);
  assert.equal(requestsInspectionPhoto("Do not take a photograph in unsafe traffic."),false);
});

test("a mixed-language citizen question returns status, distinct stored timestamps, and authorized links", () => {
  const reportAt = "2026-06-01T20:02:00Z";
  const closeAt = "2026-06-01T20:11:00Z";
  const facts = {ticket:"VS-DEMO",stage:"closed",verification:"reviewed",assignment:null,proposed:null,estimate:null,
    history:[{stage:"work_completed",at:reportAt},{stage:"closed",at:closeAt}]};
  const question = "నేను ఇచ్చిన complaint complete చేశారా? ఎప్పుడు complete చేశారు? Pothole బాగా చేసిన photo కూడా చూపించండి.";
  const reply = statusReply(facts,"te-IN",question,true);
  assert.match(reply.answer,/కేసును ముగించారు/u);
  assert.match(reply.answer,/నివేదిక సమర్పించారు/u);
  assert.ok(reply.answer.includes(trackingDate("te-IN",reportAt)));
  assert.ok(reply.answer.includes(trackingDate("te-IN",closeAt)));
  assert.deepEqual(reply.targets,["photo"]);
  assert.equal(statusReply(facts,"te-IN",question,false).targets,undefined);
  assert.deepEqual(statusReply(facts,"en-IN","Show the photo. How can I report it again?",true).targets,["photo","again"]);
  const missing = statusReply({...facts,stage:"in_progress",history:[]},"en-IN","When was the repair completed? Show a photo.",false);
  assert.equal(missing.answer,"There is no recorded answer to that yet.");
});

test("migration grants neither duplicate preview nor external comparison to historical photos", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const migration of migrations.slice(0,11)) db.exec(migration);
    db.prepare("INSERT INTO users(id,role,display_name,created_at) VALUES ('citizen','citizen','Demo','2026-06-01')").run();
    db.prepare(`INSERT INTO staged_and_submitted_photos
      (id,owner_id,bytes,hash,metadata,expires_at,created_at,field_share)
      VALUES ('historical','citizen',x'00','hash','{}','2026-06-02','2026-06-01',0)`).run();
    db.exec(migrations[11]);
    assert.deepEqual({...db.prepare("SELECT field_share,cluster_share,cluster_compare FROM staged_and_submitted_photos").get()},
      {field_share:0,cluster_share:0,cluster_compare:0});
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  } finally {db.close();}
});
