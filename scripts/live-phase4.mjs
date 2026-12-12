import "./source-imports.mjs";

const { createSarvam, ProviderError } = await import("../src/lib/ai/sarvam.ts");
const { compareSemantic } = await import("../src/lib/cluster/semantic.ts");
const { matchPolicy, rankIncident } = await import("../src/lib/cluster/match.ts");

const key = process.env.SARVAM_API_KEY?.trim();
if (!key) {
  console.log("Sarvam live verification skipped: no configured key.");
  process.exit(2);
}

const place = {
  city: "Hyderabad", state: "Telangana", district: "Hyderabad", locality: "Synthetic locality",
  address: "Sapphire Library Gate 7, Camellia Street", pin: { lat: 17.4371, lon: 78.4482 },
};
const examples = [
  { language: "te-IN", transcript: "కామెలియా వీధిలో సఫైర్ లైబ్రరీ గేటు 7 బయట పైపు 12 నుంచి నీరు కారుతోంది." },
  { language: "hi-IN", transcript: "कैमेलिया स्ट्रीट में सफायर लाइब्रेरी के गेट 7 के बाहर पाइप 12 से पानी रिस रहा है।" },
  { language: "en-IN", transcript: "Water is leaking from pipe 12 outside Sapphire Library Gate 7 on Camellia Street." },
];

const requests = [];
let usage;
const send = async (url, options) => {
  const path = new URL(url).pathname;
  try {
    const response = await fetch(url, options);
    requests.push({ path, status: response.status });
    if (path.endsWith("completions") && response.ok) {
      const body = await response.clone().json().catch(() => null);
      const { prompt_tokens: input, completion_tokens: output } = body?.usage ?? {};
      if (Number.isFinite(input) && Number.isFinite(output)) usage = { input, output };
    }
    return response;
  } catch {
    requests.push({ path, status: "network" });
    throw new Error("Sarvam request did not reach the live endpoint.");
  }
};

const sarvam = createSarvam(key, send);
const results = {};
try {
  const reports = [];
  for (const input of examples) {
    const translation = input.language === "en-IN" ? null : await sarvam.translate(input.transcript, input.language, "en-IN");
    reports.push({ ...input, translation, category: "Water supply", place });
  }
  const now = new Date();
  const previous = (report) => ({ ...report, id: "synthetic", reportId: "synthetic", ticket: "VS-SYNTHETIC",
    reportedAt: now.toISOString(), activeAt: now.toISOString(), reportCount: 1, estimatedResolution: null, status: "received" });
  results.translationLetters = reports.slice(0, 2).map(({ translation }) => (translation.match(/\p{L}/gu) ?? []).length);
  results.sourceCharacters = examples.slice(0, 2).map(({ transcript }) => [...transcript].length);
  results.localPairs = [[0, 1], [0, 2], [1, 2]].map(([x, y]) =>
    rankIncident(reports[x], previous(reports[y]), matchPolicy({}), now.valueOf())?.candidate.quality ?? "none");
  const opinions = await compareSemantic([
    { id: "same", incoming: reports[0].translation, existing: reports[1].translation },
    { id: "distinct", incoming: reports[0].translation, existing: "Contaminated drinking water was reported from a tank across town." },
  ], key, () => true, send);
  results.semanticPairs = ["same", "distinct"].map((id) => opinions.get(id) ?? "unavailable");
  if (results.localPairs.some((value) => value !== "probable") || !opinions.size) process.exitCode = 1;
} catch (error) {
  results.error = error instanceof ProviderError ? error.code : "unavailable";
  process.exitCode = 1;
}
console.log(JSON.stringify({ ...results, requests, ...(usage ? { usage } : {}) }));
