// Loaded only in the isolated production smoke child. Never contact the actual provider here.
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const originalFetch = globalThis.fetch;
const audio = process.env.MOCK_SPEECH_AUDIO ? readFileSync(process.env.MOCK_SPEECH_AUDIO) : readFileSync(new URL("./synthetic-reply.mp3",import.meta.url));
globalThis.fetch = async (url, options) => {
  const endpoint = new URL(typeof url === "string" ? url : url.url ?? url.href);
  if (endpoint.hostname === "api.geoapify.com" && process.env.GEOAPIFY_API_KEY === "test-only") {
    if (process.env.MOCK_TRACK_LOG) {
      appendFileSync(process.env.MOCK_TRACK_LOG, JSON.stringify({ path: "geocode" }) + "\n");
      if (endpoint.searchParams.get("text") === "Synthetic transient district" && !existsSync(`${process.env.MOCK_TRACK_LOG}.geo-ready`))
        return new Response(null,{status:503});
    }
    if (endpoint.searchParams.get("text") === "IIT Gandhinagar, Gujarat, India") {
      return Response.json({results:[{name:"IIT Gandhinagar",formatted:"IIT Gandhinagar, Palaj, Gandhinagar, Gujarat, India",city:"Gandhinagar",
        suburb:"Palaj",state:"Gujarat",county:"Gandhinagar",country_code:"in",result_type:"amenity",rank:{confidence:0.99},lat:23.212,lon:72.685}]});
    }
    return Response.json({ results: [{ name:"Synthetic Station Road", formatted:"Synthetic Station Road, Bengaluru", city:"Bengaluru",
      state:"Karnataka", county:"Bengaluru Urban", country_code:"in", result_type:"street", rank:{confidence:0.99},
      lat: Number(endpoint.searchParams.get("lat") ?? 12.96), lon:Number(endpoint.searchParams.get("lon") ?? 77.60) }] });
  }
  if (endpoint.origin === "https://generativelanguage.googleapis.com" && process.env.GEMINI_API_KEY === "test-only") {
    const parts = JSON.parse(options.body).contents[0].parts;
    if (parts.filter((part)=>part.inlineData).length === 2) {
      if (process.env.MOCK_TRACK_LOG)
        appendFileSync(process.env.MOCK_TRACK_LOG, JSON.stringify({path:"cluster-vision"}) + "\n");
      return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({outcome:"mismatch"})}]}}]});
    }
    if (process.env.MOCK_TRACK_LOG) {
      appendFileSync(process.env.MOCK_TRACK_LOG, JSON.stringify({ path: "vision" }) + "\n");
      if (options.body.includes("Synthetic transient assessment") && !existsSync(`${process.env.MOCK_TRACK_LOG}.vision-ready`))
        return new Response(null,{status:503});
    }
    const unrelated = typeof options.body === "string" && options.body.includes("Synthetic stock photo");
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      relevance: unrelated ? "possibly_unrelated" : "related", categoryMatch: "consistent", manipulation: "unclear", generated: "unclear", reuse: "unclear",
      quality: "usable", visibleIssue: "observed", watermark: unrelated ? "possible_indicator" : "unclear", safety: "unclear", note: "Synthetic visible damage cue.",
    }) }] } }] });
  }
  if (endpoint.origin !== "https://api.sarvam.ai" || !process.env.MOCK_TRACK_LOG) return originalFetch(url, options);
  if (endpoint.pathname === "/speech-to-text") {
    const blob = options.body.get("file");
    if (options.body.get("model") !== "saaras:v4" || blob.type !== "audio/wav") return new Response(null, { status: 400 });
    appendFileSync(process.env.MOCK_TRACK_LOG, JSON.stringify({ path: "stt" }) + "\n");
    return Response.json({ transcript: "पानी की पाइप ठीक कर दी गई है।", language_code: "hi-IN", language_probability: 0.98 });
  }
  const body = JSON.parse(options.body);
  if (endpoint.pathname === "/v1/chat/completions") {
    return Response.json({ choices:[{message:{content:JSON.stringify({
      title:"Synthetic issue", summary:"Synthetic model suggestion", category:"Water supply", clues:[], needsClarification:false,
    })}}] });
  }
  if (endpoint.pathname === "/translate") {
    const target = body.target_language_code;
    appendFileSync(process.env.MOCK_TRACK_LOG, JSON.stringify({ path: "translate", target }) + "\n");
    if (body.input.includes("परीक्षण विफल") && !existsSync(`${process.env.MOCK_TRACK_LOG}.recovered`)) {
      return new Response(null, { status: 503 });
    }
    return Response.json({ translated_text: ({
      "en-IN": "The water pipe has been repaired.",
      "te-IN": "నీటి పైపుకు మరమ్మతు చేశారు.",
      "kn-IN": "ನೀರಿನ ಪೈಪನ್ನು ದುರಸ್ತಿ ಮಾಡಲಾಗಿದೆ.",
    })[target] ?? "Synthetic translation fixture" });
  }
  if (endpoint.pathname === "/text-to-speech") {
    appendFileSync(process.env.MOCK_TRACK_LOG, JSON.stringify({ path: "speak", target: body.language_code }) + "\n");
    return Response.json({ audios: [audio.toString("base64")] });
  }
  return new Response(null, { status: 503 });
};
