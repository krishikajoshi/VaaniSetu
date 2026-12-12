import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export async function trackingSmoke({ post, request, page, demo, stage, reportId, decision, readIncident, dbPath, fixtureAudio, fieldWork,
  providerLog, recoverProvider }) {
  const officer = await demo("officer");
  const telugu = await demo("citizen");
  const kannada = await demo("citizen");
  const outsider = await demo("citizen");
  const address = "Blue Mango Park Gate 8 on Jacaranda Road";
  const place = { state: "Gujarat", district: "Gandhinagar", city: "Gandhinagar", locality: "Sector 16",
    address, pin: { lat: 23.2154, lon: 72.6368 } };
  const input = { city: place.city, location: address, place: JSON.stringify(place), category: "Water supply",
    transcript: "Water leaks from pipe 52 outside Blue Mango Park Gate 8 on Jacaranda Road.", title: "Blue Mango supply pipe",
    language: "en-IN", demoConsent: "agreed", confirmed: "yes", locationConfirmed: "yes" };
  const sharedPhoto = (await stage(telugu,{handlingConsent:"yes"})).id;
  const saved = await post("/api/reports", { ...input, selectedLanguage: "te-IN", photoId: sharedPhoto }, telugu, { json: true });
  assert.equal(saved.status, 201);
  const first = reportId((await saved.json()).location);
  const incident = readIncident(first).incident;
  const joined = { ...input, selectedLanguage: "kn-IN", photoId: (await stage(kannada)).id };
  const preflight = await post("/api/triage", joined, kannada);
  const choice = await preflight.json();
  assert.ok(choice.candidates.some((item) => item.id === incident && item.quality === "probable"));
  const linked = await post("/api/reports", { ...joined, triageReceipt: choice.receipt, clusterDecision: "same", clusterTarget: incident }, kannada, { json: true });
  assert.equal(linked.status, 201);
  const second = reportId((await linked.json()).location);
  assert.equal(readIncident(second).incident, incident);

  const optIn = (cookie,language,consent = "ai") => post("/api/settings",
    {role:"citizen",interface:language,spoken:language,response:language,consent},cookie);
  assert.equal((await optIn(telugu,"te-IN")).status,200);
  assert.equal((await optIn(kannada,"kn-IN")).status,200);

  const speech = new FormData();
  for (const [key, value] of Object.entries({ purpose: "officer", scope: "shared", id: incident, language: "hi-IN",
    micConsent: "yes", externalConsent: "yes", demoConsent: "agreed" })) speech.set(key, value);
  speech.set("audio", fixtureAudio, "fixture.wav");
  assert.equal((await post("/api/tracking/speech", speech, telugu)).status, 404);
  const transcribed = await post("/api/tracking/speech", speech, officer);
  assert.equal(transcribed.status, 200);
  const { transcript, detected } = await transcribed.json();
  assert.equal(detected, "hi-IN");
  assert.match(transcript, /पाइप/);

  const message = { scope: "shared", target: incident, confirmed: "yes", externalConsent: "yes",
    language: "hi-IN", body: transcript, nonce: randomUUID() };
  assert.equal((await post("/api/messages", { ...message, confirmed: "no" }, officer)).status, 422);
  assert.equal((await post("/api/messages", message, telugu)).status, 401);
  const together = await post("/api/messages", message, officer);
  assert.equal(together.status, 201);
  const messageId = (await together.json()).id;
  const replay = await post("/api/messages", message, officer);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).id, messageId);
  const playback = `/api/messages/${messageId}/audio?language=te-IN`;
  assert.equal((await request(playback, { headers: { Cookie: telugu } })).status, 404);
  assert.equal((await post(`/api/messages/${messageId}`, { language: "en-IN", action: "translate" }, outsider)).status, 404);

  const automatic = await post(`/api/messages/${messageId}`,{action:"auto",language:"te-IN"},telugu);
  assert.equal(automatic.status,200);
  const view = (await automatic.json()).message;
  assert.equal(view.audioStatus,"ready");
  assert.equal(view.preferred, "నీటి పైపుకు మరమ్మతు చేశారు.");
  assert.equal(view.english, "The water pipe has been repaired.");
  const kn = await post(`/api/messages/${messageId}`, { action: "translate", language: "kn-IN" }, kannada);
  assert.match((await kn.json()).message.preferred, /ನೀರಿನ ಪೈಪ/);

  assert.equal((await optIn(telugu,"te-IN","")).status,200);
  assert.equal((await request(playback,{headers:{Cookie:telugu}})).status,404);
  assert.equal((await post(`/api/messages/${messageId}`,{action:"auto",language:"te-IN"},telugu).then(r=>r.json())).message.audioStatus,"needsConsent");
  assert.equal((await optIn(telugu,"te-IN")).status,200);

  const speak = await post(`/api/messages/${messageId}`, { action: "audio", language: "te-IN" }, telugu);
  assert.equal((await speak.json()).message.audioStatus, "ready");
  const before = await providerLog();
  const headers = { Cookie: telugu };
  const full = await request(playback, { headers });
  assert.equal(full.headers.get("content-type"), "audio/mpeg");
  assert.ok((await full.arrayBuffer()).byteLength);
  const slice = await request(playback, { headers: { ...headers, Range: "bytes=0-1" } });
  assert.equal(slice.status, 206);
  assert.equal((await slice.arrayBuffer()).byteLength, 2);
  assert.equal((await request(playback, { headers: { Cookie: outsider } })).status, 404);
  await post(`/api/messages/${messageId}`, { action: "audio", language: "te-IN" }, telugu);
  assert.deepEqual(await providerLog(), before);
  assert.equal(before.filter((r) => r.path === "translate").length, 3);
  assert.equal(before.filter((r) => r.path === "speak").length, 1);

  const sensitive = "Synthetic private scheduling note for this report.";
  const privateReply = await post("/api/messages", { scope: "private", target: first, confirmed: "yes",
    language: "en-IN", body: sensitive, nonce: randomUUID() }, officer);
  assert.equal(privateReply.status, 201);
  const privateId = (await privateReply.json()).id;
  assert.equal((await post(`/api/messages/${privateId}`, { language: "kn-IN", action: "audio" }, kannada)).status, 404);
  const own = await page("/citizen", telugu);
  const sibling = await page("/citizen", kannada);
  assert.ok(own.includes(sensitive) && own.includes(view.preferred) && own.includes("కొత్త వ్యక్తిగత సమాధానం"));
  assert.ok(!sibling.includes(sensitive) && sibling.includes("ನೀರಿನ ಪೈಪನ್ನು ದುರಸ್ತಿ ಮಾಡಲಾಗಿದೆ."));
  assert.ok(!sibling.includes("ಹೊಸ ಖಾಸಗಿ ಉತ್ತರ"));

  const getNote = new DatabaseSync(dbPath, { readOnly: true });
  let note;
  try { note = getNote.prepare("SELECT id FROM notifications WHERE source = ? AND kind = 'private_reply'").get(`message:${privateId}`).id; }
  finally { getNote.close(); }
  assert.equal((await post("/api/tracking", { action: "read", id: note }, kannada, { json: true })).status, 404);
  const openNotice = await post("/api/tracking", { action: "read", id: note }, telugu, { json: true });
  assert.equal((await openNotice.json()).location, `/citizen?view=tracking#report-${first}`);
  console.log("PASS mocked Hindi officer transcription, Telugu/Kannada delivery, English translation, protected MP3 replay, private isolation and unread links");

  const failure = await post("/api/messages", { ...message, body: "यह परीक्षण विफल होने वाला संदेश है।", nonce: randomUUID(), scope: "private", target: first }, officer);
  const failedId = (await failure.json()).id;
  const retry = () => post(`/api/messages/${failedId}`, { action: "translate", language: "te-IN" }, telugu);
  assert.equal((await (await retry()).json()).message.translationStatus,"pending");
  const retryClock = new DatabaseSync(dbPath);
  try {
    retryClock.prepare("UPDATE message_renderings SET updated_at=? WHERE message_id=?").run(Date.now()-21000,failedId);
  } finally { retryClock.close(); }
  const failedMessage = (await (await retry()).json()).message;
  assert.equal(failedMessage.preferred, null);
  assert.ok(failedMessage.body.includes("परीक्षण विफल"));
  assert.equal(failedMessage.translationStatus, "unavailable");
  await recoverProvider();
  const cooldown = new DatabaseSync(dbPath);
  try {
    cooldown.prepare("DELETE FROM intake_usage WHERE scope LIKE 'tracking:%'").run();
    cooldown.prepare("UPDATE message_renderings SET updated_at = ? WHERE message_id = ? AND state = 'unavailable'")
      .run(Date.now() - 21_000, failedId);
  } finally { cooldown.close(); }
  const recovered = (await (await retry()).json()).message;
  assert.equal(recovered.translationStatus, "ready");
  assert.equal(recovered.englishStatus, "ready");

  const step = (expected, next, cookie = officer) => post("/api/tracking",
    { ...decision("stage", incident), expected, stage: next }, cookie, { json: true });
  assert.equal((await step("received", "closed")).status, 409);
  assert.equal((await step("received", "under_verification", outsider)).status, 401);
  assert.equal((await step("received", "under_verification")).status, 200);
  assert.equal((await step("under_verification", "assigned")).status, 409);
  const verify = (method) => post("/api/tracking", { ...decision("work", incident), method }, officer, { json:true });
  assert.equal((await verify("inspection")).status,200);
  const inspection = await fieldWork(incident,"field_verification",{citizenPhotos:[
    {id:sharedPhoto,shared:true},{id:joined.photoId,shared:false},
  ]});
  assert.equal((await verify("field")).status,200);
  assert.equal((await post(`/api/messages/${inspection.message}`,{action:"translate",language:"te-IN"},telugu)).status,404);
  assert.equal((await step("under_verification", "assigned")).status, 409);
  assert.match((await post(`/api/incidents/${incident}`, { action:"route", choice:"simulation", reviewed:"yes",
    reason:"Synthetic park maintenance desk owns the fixture." }, officer)).headers.get("location"), /saved=1/);
  assert.equal((await step("under_verification", "assigned")).status, 200);
  assert.equal((await step("assigned", "closed")).status, 409);
  const completion = await fieldWork(incident,"resolution",{officer,translate:true,audio:fixtureAudio,sharePhoto:true});

  const query = await post(`/api/tracking/status/${first}`, { action: "query" }, telugu);
  assert.match((await query.json()).answer, /పని పూర్తయింది/);
  assert.equal((await post(`/api/tracking/status/${first}`, { action: "query" }, outsider)).status, 404);
  assert.match((await post(`/api/tracking/status/${first}`, { action: "speak", externalConsent:"yes" }, telugu)).headers.get("content-type"), /audio\/mpeg/);
  const completionPath = `/api/reports/${first}/completion`;
  assert.equal((await request(completionPath,{headers:{Cookie:telugu}})).status,404);
  const closed = await post("/api/tracking",{
    ...decision("stage",incident),expected:"work_completed",stage:"closed",publishPhoto:"yes",
    publicNote:"Synthetic public closure note."
  },officer,{json:true});
  assert.equal(closed.status,200);
  assert.equal((await request(completionPath,{headers:{Cookie:telugu}})).status,200);
  assert.equal((await request(`/api/reports/${second}/completion`,{headers:{Cookie:kannada}})).status,200);
  assert.equal((await request(completionPath,{headers:{Cookie:kannada}})).status,404);
  assert.equal((await request(completionPath,{headers:{Cookie:outsider}})).status,404);
  const multi = await post(`/api/tracking/status/${first}`,{action:"query",
    question:"నేను ఇచ్చిన complaint complete చేశారా? ఎప్పుడు complete చేశారు? Pothole బాగా చేసిన photo కూడా చూపించండి."},telugu);
  const status = await multi.json();
  assert.deepEqual(status.targets,["photo"]);
  assert.match(status.answer,/నివేదిక సమర్పించారు/u);
  assert.match(status.answer,/ముగిసింది/u);
  assert.equal((status.answer.match(/IST/g) ?? []).length,2);
  const photoReply = await post(`/api/tracking/status/${first}`,{action:"query",question:"మరమ్మత్తు చేసిన ఫోటో చూపించండి."},telugu);
  assert.equal((await photoReply.json()).target,"photo");
  const detail = await page(`/officer?incident=${incident}`,officer);
  assert.match(detail,/Simulation only · VaaniSetu demo repair desk/);
  assert.match(detail,/Original AI assessment/);
  assert.match(await page("/citizen?view=tracking",telugu),/Synthetic public closure note/);
  for (const subscriber of [telugu,kannada]) {
    const tracking = await page("/citizen?view=tracking",subscriber);
    assert.match(tracking,/Synthetic repair crew checked the site/);
    assert.ok(tracking.includes(completion.body) && !tracking.includes(completion.photo) && !tracking.includes(inspection.body));
  }
  const progressPath = `/api/messages/${completion.progressMessage}`;
  const progressAudio = await post(progressPath,{action:"auto",language:"te-IN"},telugu);
  const progressView = (await progressAudio.json()).message;
  assert.equal(progressView.audioStatus,"ready");
  const completedAudio = await post(`/api/messages/${completion.message}`,{action:"auto",language:"te-IN"},telugu);
  const completionView = (await completedAudio.json()).message;
  assert.equal(completionView.origin,"field_completion");
  assert.equal(completionView.audioStatus,"ready");
  assert.equal((await request(`/api/messages/${completion.message}/audio?language=te-IN`,{headers:{Cookie:telugu}})).headers.get("content-type"),"audio/mpeg");
  const mediaLog = await providerLog();
  const progressReplay = await post(progressPath,{action:"auto",language:"te-IN"},telugu);
  assert.equal((await progressReplay.json()).message.audioStatus,"ready");
  assert.equal((await request(progressPath+"/audio?language=te-IN",{headers:{Cookie:telugu,Range:"bytes=100-299"}})).status,206);
  assert.deepEqual(await providerLog(),mediaLog);
  const corrupt = new DatabaseSync(dbPath);
  try {
    corrupt.prepare("UPDATE message_renderings SET audio=zeroblob(250) WHERE message_id=? AND language='te-IN' AND kind='audio'")
      .run(completion.progressMessage);
  } finally { corrupt.close(); }
  assert.equal((await request(progressPath+"/audio?language=te-IN",{headers:{Cookie:telugu}})).status,404);
  const repaired = await post(progressPath,{action:"audio",language:"te-IN"},telugu);
  assert.equal((await repaired.json()).message.audioStatus,"ready");
  assert.equal((await request(progressPath+"/audio?language=te-IN",{headers:{Cookie:telugu}})).status,200);
  assert.equal(readIncident(second).stage, "closed");
  assert.equal((await step("closed", "reopened")).status, 409);
  const closedPage = await page("/officer?status=closed", officer);
  assert.ok(closedPage.includes(input.title));
  assert.doesNotMatch(closedPage,/· Flagged/);
  assert.match(await page("/citizen?view=tracking", telugu), /పని పూర్తయిందని అధికారి పరిశీలించి కేసును ముగించారు/);
  assert.match(await page(`/citizen?again=${first}`, telugu), /Report issue again/);
  const newPhoto = (await stage(telugu)).id;
  const recur = { ...input, selectedLanguage:"te-IN", photoId:newPhoto, recurrence:first,
    transcript:"Synthetic repeat leak at the same named public park." };
  assert.equal((await post("/api/reports", { ...recur, recurrence:second }, telugu, { json:true })).status, 409);
  const preview = await (await post("/api/triage", recur, telugu)).json();
  assert.deepEqual(preview.candidates, []);
  const savedAgain = await post("/api/reports", { ...recur, triageReceipt:preview.receipt }, telugu, { json:true });
  assert.equal(savedAgain.status, 201);
  const recurrence = reportId((await savedAgain.json()).location);
  assert.notEqual(readIncident(recurrence).incident, incident);
  assert.equal(readIncident(first).stage, "closed");
  const db = new DatabaseSync(dbPath, { readOnly:true });
  try {
    assert.equal(db.prepare("SELECT prior_incident_id FROM report_recurrences WHERE report_id=?").get(recurrence).prior_incident_id, incident);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE incident_id=? AND kind='resolution' AND value='closed'").get(incident).n, 2);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
  console.log("PASS independent progress and completion audio caches and recovery, field photo consent, multi-intent status, officer closure and linked recurrence");
}
