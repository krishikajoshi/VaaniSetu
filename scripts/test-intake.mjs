import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import "./source-imports.mjs";

const { createSarvam } = await import("../src/lib/ai/sarvam.ts");
const { languages, categories } = await import("../src/lib/domain.ts");
const { categoriesFor, messagesFor, errorFor } = await import("../src/lib/intake/locales.ts");
const { hasPlace, localAnalysis, needsLanguageReview, spokenConfirmation } = await import("../src/lib/intake/details.ts");
const { encodeWav, inspectWav, maxAudioSeconds } = await import("../src/lib/intake/wav.ts");

const input = {
  transcript: "నీరు లీక్ అవుతోంది near the school", language: "te-IN",
  city: "Hyderabad", location: "near the school",
};
const wave = encodeWav([Float32Array.from({ length: 16000 }, (_, index) => Math.sin(index / 20) * 0.2)], 16000);

test("seven complete language configurations and category labels", () => {
  assert.equal(languages.length, 7);
  for (const { code } of languages) {
    assert.equal(Object.keys(categoriesFor(code)).length, categories.length);
    assert.ok(Object.values(messagesFor(code)).every((line) => line.length > 0));
    assert.notEqual(errorFor(code, "missing-custom-error"), "");
    if (code !== "en-IN") assert.notEqual(messagesFor(code).location, messagesFor("en-IN").location);
  }
  assert.match(messagesFor("te-IN").location, /ఎక్కడ/);
});

test("deterministic missing-place and mixed-language review; local leak category is labelled", () => {
  assert.equal(localAnalysis({ ...input, transcript: "Water leakage from the supply pipe" }).category, "Water supply");
  assert.equal(localAnalysis(input).category, "Water supply");
  assert.equal(localAnalysis(input).source, "local");
  assert.equal(localAnalysis(input).summary, null);
  assert.equal(localAnalysis({ ...input, transcript: "The sewage water is leaking" }).category, "Drainage");
  for (const place of ["", "nearby", "don't know", "తెలియదు"]) assert.equal(hasPlace(place), false);
  assert.equal(hasPlace("near the public school"), true);
  assert.equal(needsLanguageReview("Water leakage from the pipe", "te-IN"), true);
  assert.equal(needsLanguageReview(input.transcript, "te-IN"), true);
  assert.equal(needsLanguageReview("నీరు లీక్ అవుతోంది", "te-IN"), false);
  assert.equal(needsLanguageReview("నీరు లీక్ అవుతోంది", "te-IN", "hi-IN"), true);
  assert.equal(spokenConfirmation("అవును.", "te-IN"), true);
  assert.equal(spokenConfirmation("No, not yet.", "en-IN"), false);
});

test("AudioWorklet capture and bounded PCM/WAV format with synthetic input", async () => {
  class Processor {
    port = { postMessage: (message) => this.messages.push(message) };
    messages = [];
  }
  let Worklet;
  const code = await readFile(new URL("../public/voice-capture.js", import.meta.url), "utf8");
  runInNewContext(code, { AudioWorkletProcessor: Processor, registerProcessor(name, constructor) {
    assert.equal(name, "vaani-capture");
    Worklet = constructor;
  } });
  const capture = new Worklet();
  const signal = Float32Array.from({ length: 4800 }, (_, index) => Math.sin(index / 8) * 0.25);
  for (let index = 0; index < signal.length; index += 128) capture.process([[signal.subarray(index, index + 128)]]);
  capture.port.onmessage();
  assert.equal(capture.messages.at(-1).finished, true);
  const chunks = capture.messages.slice(0, -1).map(({ frames }) => frames);
  assert.equal(chunks.reduce((sum, item) => sum + item.length, 0), 4800);
  assert.deepEqual(inspectWav(encodeWav(chunks, 16000)), { rate: 16000, seconds: 0.3 });
  assert.deepEqual(inspectWav(wave), { rate: 16000, seconds: 1 });
  assert.equal(inspectWav(wave.subarray(0, -1)), null);
  assert.equal(inspectWav(encodeWav([new Float32Array(100)], 16000)), null);
  assert.equal(inspectWav(encodeWav([new Float32Array(30 * 48000)], 48000)).seconds, maxAudioSeconds);
  const invalid = wave.slice();
  new DataView(invalid.buffer).setUint16(22, 2, true);
  assert.equal(inspectWav(invalid), null);
});

test("mocked Sarvam transport checks STT, translation, synthesis and grounded analysis requests", async () => {
  const seen = [];
  const fakeKey = "unit-test-placeholder";
  const mockFetch = async (url, options) => {
    const endpoint = new URL(url);
    assert.equal(endpoint.origin, "https://api.sarvam.ai");
    assert.equal(options.headers["api-subscription-key"], fakeKey);
    assert.equal(options.redirect, "error");
    seen.push(endpoint.pathname);
    if (endpoint.pathname === "/speech-to-text") {
      assert.equal(options.body.get("model"), "saaras:v4");
      assert.equal(options.body.get("language_code"), "unknown");
      assert.equal(options.body.get("mode"), "codemix");
      const audio = options.body.get("file");
      assert.equal(audio.type, "audio/wav");
      assert.equal(inspectWav(new Uint8Array(await audio.arrayBuffer())).seconds, 1);
      return Response.json({ transcript: input.transcript, language_code: "te-IN", language_probability: 0.5 });
    }
    const body = JSON.parse(options.body);
    if (endpoint.pathname === "/translate") {
      assert.equal(body.model, "sarvam-translate:v1");
      assert.equal(body.source_language_code, "te-IN");
      assert.equal(body.target_language_code, "en-IN");
      return Response.json({ translated_text: "Water is leaking near the school" });
    }
    if (endpoint.pathname === "/text-to-speech") {
      assert.equal(body.language_code, "te-IN");
      assert.equal(body.model, "bulbul:v4-flash");
      assert.equal(body.output_audio_codec, "mp3");
      return Response.json({ audios: [Buffer.from([255, 251, 144, 0, 1, 0]).toString("base64")] });
    }
    assert.equal(endpoint.pathname, "/v1/chat/completions");
    assert.equal(body.model, "sarvam-105b-conversations");
    assert.equal(body.response_format.type, "json_object");
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      title: "నీటి లీక్", summary: "Water is leaking near the school.", category: "Water supply",
      clues: ["near the school", "invented street", "near the school"], needsClarification: false,
    }) } }] });
  };
  const api = createSarvam(fakeKey, mockFetch);
  assert.deepEqual(await api.transcribe(wave), { transcript: input.transcript, detected: "te-IN", uncertain: true });
  assert.equal(await api.translate(input.transcript, "te-IN", "en-IN"), "Water is leaking near the school");
  assert.equal((await api.synthesize(messagesFor("te-IN").location, "te-IN")).length, 6);
  const result = await api.analyze(input);
  assert.equal(result.category, "Water supply");
  assert.deepEqual(result.clues, ["near the school"]);
  assert.equal(seen.length, 4);
});

test("mocked Sarvam API failures are mapped without leaking upstream bodies", async () => {
  for (const [status, code] of [[400, "unsupported"], [402, "access"], [403, "access"], [429, "limited"], [503, "unavailable"]]) {
    const api = createSarvam("test-placeholder", async () => new Response("UPSTREAM PRIVATE DETAIL", { status }));
    await assert.rejects(() => api.transcribe(wave), { message: code });
  }
  for (const [cause, code] of [[new DOMException("message", "TimeoutError"), "timeout"], [new Error("connection failed"), "network"]]) {
    const api = createSarvam("test-placeholder", async () => { throw cause; });
    await assert.rejects(() => api.transcribe(wave), { message: code });
  }
  const invalid = createSarvam("test-placeholder", async () => Response.json({ choices: [{ message: { content: "{}" } }] }));
  await assert.rejects(() => invalid.analyze(input), { message: "unavailable" });
});

const { compareGps, parseGps, parseLocation, emptyLocation } = await import("../src/lib/location/model.ts");
const { createGeoapify } = await import("../src/lib/location/geocoder.ts");
const { createGeminiVision } = await import("../src/lib/verify/vision.ts");
const { nearImageHash } = await import("../src/lib/verify/hash.ts");

test("visual hash similarity uses a bounded Hamming distance", () => {
  assert.equal(nearImageHash("0000000000000000", "000000000000001f"), true);
  assert.equal(nearImageHash("0000000000000000", "000000000000003f"), false);
});

test("location parser and GPS uncertainty outcomes", () => {
  const pin = { lat: 12.3, lon: 76.6 };
  const sample = (lat, lon, accuracy) => parseGps({ kind: "sample", sample: { lat, lon, accuracy } });
  assert.equal(compareGps(pin, { kind: "denied" }).status, "denied");
  assert.equal(compareGps(pin, { kind: "unavailable" }).status, "unavailable");
  assert.equal(compareGps(pin, sample(12.3, 76.6, 255)).status, "inaccurate");
  assert.equal(compareGps(pin, sample(12.3017, 76.6, 30)).status, "consistent");
  assert.equal(compareGps(pin, sample(12.32, 76.6, 30)).status, "mismatch");
  assert.equal(compareGps(null, sample(12.3, 76.6, 30)).status, "manual");
  assert.equal(parseGps({ kind: "sample", sample: { ...pin, accuracy: -1 } }), null);
  assert.deepEqual(parseLocation({ ...emptyLocation, pin }), { ...emptyLocation, pin });
  assert.equal(parseLocation({ ...emptyLocation, pin: { lat: 91, lon: 76 } }), null);
});

test("mocked Geoapify uses an India filter and preserves the selected pin on reverse lookup", async () => {
  const fetcher = async (url) => {
    assert.equal(url.origin, "https://api.geoapify.com");
    assert.equal(url.searchParams.get("filter"), "countrycode:in");
    return Response.json({ results: [
      { country_code: "in", formatted: "Sample result", city: "Mysuru", state: "Karnataka", lat: 12.3, lon: 76.6 },
      { country_code: "gb", formatted: "Out of scope", lat: 10, lon: 10 },
    ] });
  };
  const geocode = createGeoapify("fixture-key", fetcher);
  assert.equal((await geocode("Mysuru", "en-IN")).length, 1);
  const pin = { lat: 12.35, lon: 76.65 };
  assert.deepEqual((await geocode(pin, "te-IN"))[0].pin, pin);
  await assert.rejects(() => createGeoapify("fixture-key", async () => new Response(null, { status: 429 }))("Mysuru", "en-IN"), /unavailable/);
});

test("mocked vision verifies the privacy-preserving request and validates advisory values", async () => {
  const assessment = { relevance: "related", categoryMatch: "consistent", manipulation: "unclear", generated: "unclear", reuse: "unclear", quality: "usable", visibleIssue: "observed", watermark: "unclear", safety: "unclear", note: "Fixture only." };
  const send = async (url, request) => {
    assert.match(url, /gemini-3\.1-flash-lite:generateContent$/);
    const body = JSON.parse(request.body);
    assert.equal(body.contents[0].parts[1].inlineData.mimeType, "image/jpeg");
    assert.ok(body.generationConfig.responseJsonSchema.required.includes("reuse"));
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(assessment) }] } }] });
  };
  assert.deepEqual(await createGeminiVision("fixture-key", send).assess(new Uint8Array([255, 216]), "Synthetic test", "Roads"), assessment);
  const invalid = createGeminiVision("fixture-key", async () => Response.json({ candidates: [] }));
  await assert.rejects(() => invalid.assess(new Uint8Array([0]), "Synthetic test", "Roads"), /invalid assessment/);
});
