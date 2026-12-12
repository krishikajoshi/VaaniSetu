import "./source-imports.mjs";
import assert from "node:assert/strict";
import test from "node:test";
const { languages } = await import("../src/lib/domain.ts");
const { promptText } = await import("../src/lib/experience/prompt.ts");
const { addressInComplaint, duplicateAnswer, extractSpokenAddress, spokenAddress } = await import("../src/lib/location/spoken.ts");
const { proposeRoute } = await import("../src/lib/routing/route.ts");
const { evidenceDecision } = await import("../src/lib/verify/policy.ts");
const { createGeoapify } = await import("../src/lib/location/geocoder.ts");
const { openMedia, deviceFailure, capturePosition } = await import("../src/lib/experience/device.ts");
const { missingLocationFields } = await import("../src/lib/location/validation.ts");

test("voice prompts and spoken address capture preserve stated location details", () => {
  for (const { code } of languages) {
    assert.ok(promptText(code, "greeting").length > 12);
    assert.ok(promptText(code, "routeCorrection").length > 8);
    assert.ok(promptText(code, "locationRequired").length > 12);
    assert.ok(promptText(code, "addressClarify").length > 15);
  }
  assert.equal(addressInComplaint("The pipe is leaking. The address is Gate 3, Ashoka Lane."), "Gate 3, Ashoka Lane");
  assert.equal(addressInComplaint("There is a leak every morning."), "");
  assert.equal(spokenAddress("చిరునామా: సఫైర్ లైబ్రరీ గేట్ 7"), "సఫైర్ లైబ్రరీ గేట్ 7");
  assert.equal(duplicateAnswer("వేరే సమస్య"), "different");
  assert.equal(duplicateAnswer("not sure"), "review");
});

test("mixed-language address extraction retains explicit places and drops complaint sentences", () => {
  assert.deepEqual(extractSpokenAddress("నీరు లీక్ అవుతోంది near Sapphire Library Gate 7, హైదరాబాద్. Please fix the pipe."), {
    address: "Sapphire Library Gate 7", city: "Hyderabad", state: "", locality: "", query: "Sapphire Library Gate 7, Hyderabad",
  });
  assert.equal(spokenAddress("మాదాపూర్ లో Sapphire Library daggara, హైదరాబాద్"), "మాదాపూర్, Sapphire Library, Hyderabad");
  assert.equal(spokenAddress("Locality: Example Nagar, Landmark: Sapphire Park, city: Bengaluru, Karnataka."),
    "Sapphire Park, Example Nagar, Bengaluru, Karnataka");
  assert.equal(spokenAddress("There is a leak every morning."), "");
  assert.equal(spokenAddress("Maybe Sapphire Library, I'm not sure"), "");
  assert.equal(spokenAddress("Maybe near Sapphire Library, Hyderabad"), "");
  assert.equal(spokenAddress("A leak near Sapphire Library in Bangalore."), "Sapphire Library, Bengaluru");
  assert.equal(spokenAddress("Sapphire Library, Hyderabad, Bengaluru"), "");
  assert.equal(spokenAddress("Road, metro station"), "");
  assert.deepEqual(missingLocationFields({ locality: "", address: "Sapphire Library", state: "Telangana", city: "" }), ["locality", "city"]);
});

test("contextual media starts with one native request and distinguishes denial from unavailable devices", async () => {
  const browser = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const calls = [];
  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: { isSecureContext: true } });
    const simulated = {
      mediaDevices: { async getUserMedia(request) {
        calls.push(request);
        if (request.video) throw new DOMException("synthetic denial", "NotAllowedError");
        return { getTracks: () => [{ stop() { calls.push("stopped"); } }] };
      } },
      geolocation: { getCurrentPosition(allow) {
        calls.push("GPS");
        allow({ coords: { latitude: 12, longitude: 77, accuracy: 15 } });
      } },
    };
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: simulated });
    const mic = await openMedia("microphone");
    mic.getTracks()[0].stop();
    await assert.rejects(openMedia("camera"), (error) => deviceFailure(error) === "denied");
    assert.deepEqual(await capturePosition(), { kind: "sample", sample: { lat: 12, lon: 77, accuracy: 15 } });
    assert.deepEqual(calls, [{ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } },
      "stopped", { video: { facingMode: { ideal: "environment" } }, audio: false }, "GPS"]);
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
    await assert.rejects(openMedia("microphone"), (error) => deviceFailure(error) === "unavailable");
    assert.deepEqual(await capturePosition(), { kind: "unavailable" });
  } finally {
    if (browser) Object.defineProperty(globalThis, "navigator", browser);
    else delete globalThis.navigator;
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else delete globalThis.window;
  }
});

test("remote verification requires camera evidence, a visible cue and compatible location", () => {
  const findings = {
    source: "camera", vision: "assessed", photoLocation: "consistent",
    assessment: { relevance: "related", categoryMatch: "consistent", visibleIssue: "observed" },
  };
  assert.equal(evidenceDecision("Roads", findings).eligible, true);
  assert.equal(evidenceDecision("Roads", findings).visuallyConsistent, true);
  for (const category of ["Electricity", "Streetlights", "Public transport"]) {
    assert.equal(evidenceDecision(category, findings).eligible, false);
    assert.equal(evidenceDecision(category, findings).staticLimit, true);
  }
  assert.equal(evidenceDecision("Roads", { ...findings, source: "evaluation" }).eligible, false);
  assert.equal(evidenceDecision("Roads", { ...findings, photoLocation: "possible_mismatch" }).location, true);
  assert.equal(evidenceDecision("Roads", { ...findings, exactDuplicate: true }).reused, true);
  assert.equal(evidenceDecision("Roads", { ...findings, assessment: { ...findings.assessment, watermark: "possible_indicator" } }).suspicious, true);
  assert.equal(evidenceDecision("Roads", { ...findings, assessment: { ...findings.assessment, relevance:"possibly_unrelated" } }).unrelated, true);
  assert.equal(evidenceDecision("Roads", null).unavailable, true);
  assert.equal(evidenceDecision("Roads", findings, "The pavement has a sinkhole").physical, true);
});

test("non-Metro routing needs the original service cue, a precise receipt and compatible scope", () => {
  const place = { city: "Bengaluru", state: "Karnataka", district: "Bengaluru Urban", pin: { lat: 12.95, lon: 77.60 }, gps: { status: "manual" } };
  const proof = { source: "Geoapify", feature: "Sample Road", type: "street" };
  const original = "A labelled BWSSB pipe is leaking on Sample Road";
  assert.equal(proposeRoute(place, "Water supply", proof, [], original).proposed, "blr-bwssb");
  assert.equal(proposeRoute(place, "Water supply", proof, [], "A pipe is leaking").proposed, null);
  assert.equal(proposeRoute({ ...place, district: "Bengaluru Rural" }, "Water supply", proof, [], original).proposed, null);
  assert.equal(proposeRoute(place, "Water supply", proof, ["vision"], original).proposed, null);
  assert.equal(proposeRoute(place, "Water supply", { ...proof, type: "city" }, [], original).proposed, null);
});

test("spoken address lookup supplies selectable geographic fields from the provider", async () => {
  const label = "Ashoka Lane, Sample District, Bengaluru";
  const find = createGeoapify("fixture", async (url) => {
    assert.equal(url.searchParams.get("text"), "Ashoka Lane, Bengaluru");
    return Response.json({ results: [
      { formatted: label, lat: 12.95, lon: 77.60, country_code: "in", district: "Bengaluru Urban", city: "Bengaluru",
        state: "Karnataka", suburb: "Sample District", result_type: "street", rank: { confidence: 0.94 } },
      { formatted: "Different country", lat: 20, lon: 30, country_code: "eg" },
    ] });
  });
  const [candidate, ...others] = await find(spokenAddress("Address: Ashoka Lane, Bengaluru."), "en-IN");
  assert.equal(others.length, 0);
  assert.deepEqual([candidate.address, candidate.city, candidate.district, candidate.state, candidate.locality],
    [label, "Bengaluru", "Bengaluru Urban", "Karnataka", "Sample District"]);
});
