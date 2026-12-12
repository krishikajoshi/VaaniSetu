import "./source-imports.mjs";
import { readFile } from "node:fs/promises";
const { matchPolicy, rankIncident } = await import("../src/lib/cluster/match.ts");
const fixtures = JSON.parse(await readFile(new URL("./fixtures/phase6b-holdout.json",import.meta.url),"utf8"));
const at = "2026-11-29T00:00:00.000Z";
const now = Date.parse(at);
const results = {tp:0,fp:0,tn:0,fn:0};
for (const item of fixtures) {
  const place = {city:"Bengaluru",state:"Karnataka",district:"Bengaluru Urban",locality:"Synthetic neighbourhood",
    address:item.address,pin:{lat:12.935,lon:77.612}};
  const input = {category:item.category,place,language:"en-IN",transcript:item.a,translation:null};
  const existing = {...input,
    place:{...place,address:item.otherAddress ?? place.address,pin:item.noPin ? null : {...place.pin,lat:place.pin.lat+(item.offset ?? 0.0001)}},
    transcript:item.b,language:item.translation ? "te-IN" : "en-IN",translation:item.translation ?? null,
    status:item.resolved ? "resolved" : "reviewing",reportedAt:at,activeAt:at,reportCount:1,estimatedResolution:null,ticket:"VS-TEST",id:item.id,reportId:item.id};
  const predicted = rankIncident(input,existing,matchPolicy({}),now)?.candidate.quality === "probable";
  const label = predicted ? (item.same ? "tp" : "fp") : (item.same ? "fn" : "tn");
  results[label]++;
  console.log(item.id,label);
}
console.log("Synthetic Phase 6B holdout",results);
