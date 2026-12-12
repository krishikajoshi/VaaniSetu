import { requestTimings } from "@/lib/ai/timing";
import { createGeoapify } from "@/lib/location/geocoder";
import { coordinates } from "@/lib/location/model";
import { hasPlace, languageCode } from "@/lib/intake/details";
import { privateJson, sameOriginForm } from "@/lib/http";
import { digest, takeAiBudget } from "@/lib/db/intake";
import { currentActor, experienceFor } from "@/lib/session";
import { locationDigest, savePhase4Receipt } from "@/lib/db/phase4-receipts";

let nextRequest = 0;
type Lookup = { results: (Omit<Awaited<ReturnType<ReturnType<typeof createGeoapify>>>[number], "proof"> & {receipt:string|null})[] };
const lookups = new Map<string, { expires:number; result:Promise<Lookup> }>();

export async function POST(request: Request) {
  const actor = await currentActor("citizen");
  if (!actor) return privateJson({ error: "session" }, 401);
  const input = await sameOriginForm(request);
  if (input.status !== 200) return privateJson({ error: "invalid" }, input.status);
  const key = process.env.GEOAPIFY_API_KEY?.trim();
  if (!key) return privateJson({ error: "geocodeOff" }, 503);
  if (!(await experienceFor(actor)).consent.includes("geocode")) return privateJson({error:"consent"},403);
  const { form } = input;
  const query = form.get("query")?.trim();
  const lat = form.get("lat");
  const lon = form.get("lon");
  const point = lat?.trim() && lon?.trim() ? coordinates(Number(lat), Number(lon)) : null;
  const language = languageCode(form.get("language"));
  if (form.get("consent") !== "yes" || !language || (query ? query.length < 3 || query.length > 250 : !point)) {
    return privateJson({ error: "invalid" }, 422);
  }
  const keyForLookup = digest(JSON.stringify([actor.id, language, query?.normalize("NFC").replace(/\s+/gu," ").toLowerCase() || point]));
  const now = Date.now();
  const cached = lookups.get(keyForLookup);
  if (cached && cached.expires > now) {
    try { return privateJson(await cached.result); }
    catch { return privateJson({ error:"geocodeOff" }, 502); }
  }
  if (now < nextRequest || !takeAiBudget(actor, 1, "geocode")) return privateJson({ error: "limited" }, 429);
  nextRequest = now + 500;
  if (lookups.size >= 64) lookups.delete(lookups.keys().next().value!);
  const task = createGeoapify(key)(query || point!, language).then((results)=>({results: results.map(({ proof, ...place }) => ({
    ...place, receipt: proof && hasPlace(place.city, 80) && hasPlace(place.state, 100)
      ? savePhase4Receipt(actor, "place", locationDigest(place), proof) : null,
  }))}));
  const entry = {expires:now + 120_000,result:task};
  lookups.set(keyForLookup,entry);
  try {
    const timing = requestTimings();
    return timing.response(privateJson(await timing.measure("geocoding", () => task)));
  } catch {
    if (lookups.get(keyForLookup) === entry) lookups.delete(keyForLookup);
    return privateJson({ error: "geocodeOff" }, 502);
  }
}
