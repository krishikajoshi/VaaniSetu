import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export function createFieldWorkflow({post, request, page, dbPath, image}) {
  return async function fieldWork(incident, team, options = {}) {
    const db = new DatabaseSync(dbPath, {readOnly:true});
    let id;
    let progressMessage;
    try { id = db.prepare("SELECT id FROM field_assignments WHERE incident_id=? AND team=? ORDER BY rowid DESC LIMIT 1").get(incident,team)?.id; }
    finally { db.close(); }
    assert.ok(id, "officer action must persist an assignment");
    const enter = async (role) => {
      const response = await post("/api/field/session",{team:role,agree:"yes"});
      assert.equal(response.status,303);
      return response.headers.getSetCookie()[0].split(";")[0];
    };
    const actor = await enter(team);
    const teammate = await enter(team);
    const wrong = await enter(team === "resolution" ? "field_verification" : "resolution");
    const rivalTeam = team === "resolution" ? "field_verification" : "resolution";
    const base = `/api/field/${team}/${id}`;
    const action = (name, extra = {}, cookie = actor, path = base) =>
      post(path + "/update",{action:name,confirmed:"yes",language:"en-IN",...extra},cookie,{json:true});
    if (options.checkScope) {
      assert.match(await page(`/field?team=${team}&id=${id}`,actor),/Accept assignment/);
      assert.equal((await action("accept",{},wrong,`/api/field/${rivalTeam}/${id}`)).status,404);
      assert.equal((await action("submit",{body:"Synthetic premature outcome.",outcome:"confirmed"})).status,409);
      const forged = actor.slice(actor.indexOf("=")+1);
      assert.equal((await post("/api/tracking",{action:"estimate",id,estimate:"",confirmed:"yes",reason:"Role isolation."},
        `vaanisetu_demo_officer=${forged}`,{json:true})).status,401);
    }
    assert.equal((await action("accept")).status,200);
    assert.equal((await action("start",{},teammate)).status,404);
    for (const evidence of options.citizenPhotos ?? (options.citizenPhoto ? [options.citizenPhoto] : [])) {
      const path = base + "/citizen-photo?photo=" + evidence.id;
      const assignment = await page(`/field?team=${team}&id=${id}`,actor);
      assert.equal(assignment.includes(path),evidence.shared);
      assert.equal((await request(path,{headers:{Cookie:actor}})).status,evidence.shared ? 200 : 404);
      assert.equal((await request(path,{headers:{Cookie:teammate}})).status,404);
    }
    assert.equal((await action("start")).status,200);

    if (options.translate) {
      const prefs = new URLSearchParams({role:team,interface:"en-IN",spoken:"en-IN",response:"te-IN",consent:"ai"});
      assert.equal((await post("/api/settings",prefs,actor)).status,200);
    }
    let photo;
    if (team === "resolution") {
      assert.equal((await action("submit",{body:"Synthetic completion without a photo."})).status,409);
      const update = {translateConsent:options.translate ? "yes" : "",body:"Synthetic repair crew checked the site and began the reported work.",nonce:randomUUID()};
      assert.equal((await action("progress",update)).status,200);
      assert.equal((await action("progress",update)).status,200);
      assert.equal((await action("progress",{...update,body:"A different update for the same nonce."})).status,409);
      const upload = (details) => {
        const form = new FormData();
        form.set("photo",image,"synthetic-team.png");
        form.set("photoConsent","yes");
        for (const [key,value] of Object.entries(details)) form.set(key,value);
        return post(base + "/photo",form,actor);
      };
      if (options.camera) {
        assert.doesNotMatch(await page(`/field?team=${team}&id=${id}`,actor),/Upload test photo \(hackathon evaluation only\)/);
        assert.equal((await upload({source:"evaluation"})).status,403);
        assert.equal((await post(base + "/capture",{demoConsent:"agreed"},actor)).status,403);
        assert.equal((await post("/api/settings",{role:team,action:"device",device:"camera"},actor)).status,200);
        const capture = await post(base + "/capture",{demoConsent:"agreed"},actor);
        assert.equal(capture.status,200);
        const {challenge} = await capture.json();
        const parameters = {source:"camera",challenge,capturedAt:String(Date.now())};
        const uploaded = await upload(parameters);
        assert.equal(uploaded.status,201);
        photo = (await uploaded.json()).photo;
        assert.equal((await upload(parameters)).status,403);
      } else {
        const uploaded = await upload({source:"evaluation"});
        assert.equal(uploaded.status,201);
        photo = (await uploaded.json()).photo;
      }
    }
    if (options.requiredInspectionPhoto) {
      assert.equal((await action("submit",{outcome:"confirmed",body:"Synthetic finding without a photo."})).status,409);
    }
    if (options.audio) {
      const speech = new FormData();
      speech.set("audio",options.audio,"synthetic.wav");
      speech.set("micConsent","yes");
      speech.set("demoConsent","agreed");
      assert.equal((await post(base + "/speech",speech,actor)).status,403);
      speech.set("externalConsent","yes");
      assert.equal((await post(base + "/speech",speech,teammate)).status,404);
      const result = await post(base + "/speech",speech,actor);
      assert.equal(result.status,200);
      assert.ok((await result.json()).transcript);
    }
    const outcome = options.outcome ?? "confirmed";
    const body = team === "resolution" ? "Synthetic crew filled the defect, compacted the patch and inspected the surface."
      : "Synthetic inspector recorded the observation requested for this exercise.";
    const submitted = await action("submit",{body,outcome,...(photo ? {photo} : {}),...(options.translate ? {translateConsent:"yes"} : {}),...(options.sharePhoto ? {shareCompletionPhoto:"yes"} : {})});
    assert.equal(submitted.status,200,`Submit ${team} report`);
    const state = new DatabaseSync(dbPath, {readOnly:true});
    try {
      const report = state.prepare("SELECT message_id AS message FROM field_reports WHERE assignment_id=?").get(id);
      assert.ok(report);
      if (photo) {
        const displayed = await request(`/api/field/${team}/${photo}/photo`,{headers:{Cookie:actor}});
        assert.equal(displayed.status,200);
        assert.equal(displayed.headers.get("content-type"),"image/jpeg");
        assert.equal((await request(`/api/field/officer/${photo}/photo`,{headers:{Cookie:options.officer}})).status,200);
        assert.equal((await request(`/api/field/officer/${photo}/photo`,{headers:{Cookie:actor}})).status,404);
        assert.equal((await request(`/api/field/${team}/${photo}/photo`,{headers:{Cookie:teammate}})).status,404);
        const updates = state.prepare("SELECT message_id AS message FROM field_updates WHERE assignment_id=?").all(id);
        assert.equal(updates.length,1);
        progressMessage = updates[0].message;
      }
      return {id,body,photo,message:report.message,progressMessage};
    } finally { state.close(); }
  };
}
