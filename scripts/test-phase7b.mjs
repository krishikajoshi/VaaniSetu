import "./source-imports.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

const { complaintTitle, localAnalysis } = await import("../src/lib/intake/details.ts");
const { extractSpokenAddress } = await import("../src/lib/location/spoken.ts");
const { createGeoapify } = await import("../src/lib/location/geocoder.ts");
const { interpretOfficerAction, officerIntent, inspectionSuggestion } = await import("../src/lib/track/officer-intent.ts");
const { statusReply } = await import("../src/lib/track/status.ts");
const { hasMp3Frames } = await import("../src/lib/ai/mp3.ts");
const { migrations } = await import("../src/lib/db/schema.ts");

test("mixed complaint keeps a grounded title and a named hostel, while a vague college reference stays ambiguous",()=>{
  const text="మా college దగ్గర water pipe leak అవుతున్నాది.";
  assert.equal(localAnalysis({transcript:text,language:"te-IN",city:"",location:""}).title,"Water pipeline leakage");
  assert.equal(complaintTitle("There is a pothole","Roads"),"Road pothole");
  assert.equal(extractSpokenAddress(text,false),null);
  assert.match(extractSpokenAddress("గాంధీనగర్‌లో IIT గాంధీనగర్ hostel area-లో జరిగింది.",false).query,/hostel area/);
  assert.match(extractSpokenAddress("IIT Gandhinagar hostel road").query,/hostel road/);
  assert.match(extractSpokenAddress("आईआईटी गांधीनगर के पास गड्ढा है।",false).query,/IIT Gandhinagar/);
});

test("a county name is not copied into district unless supported by the response",async()=>{
  const fetch = async ()=>Response.json({results:[{country_code:"in",formatted:"Demo Gate",city:"Gandhinagar",lat:23.2,lon:72.6,
    county:"Example Taluka",state:"Gujarat",district:""}]});
  assert.equal((await createGeoapify("fixture",fetch)({lat:23.2,lon:72.6},"te-IN"))[0].district,"");
});

test("compound officer instructions preserve explicit review and inspection prerequisites",()=>{
  const speech="The photograph shows water leakage, but we cannot confirm whether it happened at the reported location. Assign a field verification team to inspect the site and submit their findings with fresh photograph evidence.";
  assert.equal(officerIntent(speech),"inspection");
  assert.deepEqual(interpretOfficerAction(speech,["under_verification"]),{intent:"under_verification",notice:"Begin evidence review first. Field verification can be assigned in the next step."});
  assert.equal(interpretOfficerAction(speech,["inspection"]).intent,"inspection");
  assert.equal(officerIntent("Do not assign field verification."),null);
  assert.equal(inspectionSuggestion("We cannot confirm that we found the leak."),"inconclusive");
  assert.equal(inspectionSuggestion("I found the leak at the reported site."),"confirmed");
  assert.equal(inspectionSuggestion("We did not find the leak."),"not_found");
});

test("status replies use actual dates and approved photo availability in the reply language",()=>{
  const facts={ticket:"VS-DEMO",stage:"closed",verification:"reviewed",assignment:null,proposed:null,estimate:null,
    history:[{stage:"closed",at:"2026-01-01T05:30:00Z"}]};
  assert.match(statusReply(facts,"te-IN","నా టికెట్ ఎప్పుడు క్లోజ్ చేశారు?",false).answer,/IST/);
  assert.equal(statusReply(facts,"en-IN","When did repair start?",false).answer,"There is no recorded answer to that yet.");
  assert.equal(statusReply(facts,"te-IN","మరమ్మత్తు చేసిన ఫోటో చూపించండి.",true).target,"photo");
  assert.equal(statusReply(facts,"te-IN","మరమ్మత్తు చేసిన ఫోటో చూపించండి.",false).target,undefined);
});

test("the generated fixture has complete MP3 frames, and a header alone cannot become ready",async()=>{
  assert.ok(hasMp3Frames(await readFile(new URL("./fixtures/synthetic-reply.mp3",import.meta.url))));
  assert.equal(hasMp3Frames(new Uint8Array([255,251,144,0,45,67,49,15])),false);
});

test("schema 11 preserves legacy rows and defaults to no citizen photo publication",()=>{
  const db=new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const migration of migrations.slice(0,10)) db.exec(migration);
    db.prepare("INSERT INTO users(id,role,display_name,created_at) VALUES ('officer','officer','Synthetic officer','2026-01-01')").run();
    db.prepare(`INSERT INTO incidents(id,city,status,routing_status,created_at,updated_at,public_ticket,operational_status)
      VALUES ('case','Demo','resolved','manual_review','2026-01-01','2026-01-01','VS-DEMO','closed')`).run();
    db.exec(migrations[10]);
    assert.equal(db.prepare("SELECT public_ticket FROM incidents").get().public_ticket,"VS-DEMO");
    assert.equal(db.prepare("SELECT count(*) AS n FROM citizen_closures").get().n,0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  } finally {db.close();}
});
