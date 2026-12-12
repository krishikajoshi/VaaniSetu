import "./source-imports.mjs";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { createSarvam, ProviderError } = await import("../src/lib/ai/sarvam.ts");
const { encodeWav, inspectWav } = await import("../src/lib/intake/wav.ts");
const key = process.env.SARVAM_API_KEY?.trim();
if (!key) {
  console.log("Live check requires the configured server credential.");
  process.exit(2);
}

function canonicalWav(file) {
  let rate = 0;
  for (let position = 12; position + 8 <= file.length;) {
    const kind = file.toString("ascii", position, position + 4);
    const offset = position + 8;
    const size = file.readUInt32LE(position + 4);
    if (offset + size > file.length) break;
    if (kind === "fmt " && size >= 16 && file.readUInt16LE(offset) === 1 &&
      file.readUInt16LE(offset + 2) === 1 && file.readUInt16LE(offset + 14) === 16) rate = file.readUInt32LE(offset + 4);
    if (kind === "data" && rate) {
      const samples = Float32Array.from({ length: size / 2 }, (_, i) => file.readInt16LE(offset + i * 2) / 32768);
      return encodeWav([samples], rate);
    }
    position = offset + size + size % 2;
  }
  throw new Error("local_fixture");
}

const root = await mkdtemp(join(tmpdir(), "vaani-live5-"));
const result = { requests: [] };
const send = async (url, init) => {
  const path = new URL(url).pathname;
  try {
    const response = await fetch(url, init);
    result.requests.push({ path, status: response.status });
    return response;
  } catch {
    result.requests.push({ path, status: "network" });
    throw new Error("network");
  }
};
const provider = createSarvam(key, send);
try {
  const aiff = join(root, "fixture.aiff");
  const raw = join(root, "fixture.wav");
  execFileSync("say", ["-v", "Lekha", "-o", aiff, "पानी का पाइप ठीक कर दिया गया है। कृपया जाँच करके बताइए।"], { stdio: "ignore" });
  execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@16000", "-c", "1", aiff, raw], { stdio: "ignore" });
  const wave = canonicalWav(await readFile(raw));
  const metadata = inspectWav(wave);
  if (!metadata) throw new Error("local_fixture");
  result.clipSeconds = Number(metadata.seconds.toFixed(2));
  const speech = await provider.transcribe(wave);
  result.detectedLanguage = speech.detected;
  result.hindiScript = /\p{Script=Devanagari}/u.test(speech.transcript);
  result.sourceCharacters = [...speech.transcript].length;
  if (!result.hindiScript) throw new Error("stt_quality");

  const [telugu, english] = await Promise.all([
    provider.translate(speech.transcript, "hi-IN", "te-IN"),
    provider.translate(speech.transcript, "hi-IN", "en-IN"),
  ]);
  result.teluguScript = /\p{Script=Telugu}/u.test(telugu);
  result.englishRepairMeaning = /(?:water|pipe)/i.test(english) && /(?:fix|repair)/i.test(english);
  result.teluguCharacters = [...telugu].length;
  if (!result.teluguScript || !result.englishRepairMeaning) throw new Error("translation_quality");
  const audio = await provider.synthesize(telugu, "te-IN");
  const mp3 = join(root, "reply.mp3");
  await writeFile(mp3, audio, { mode: 0o600 });
  const info = execFileSync("afinfo", [mp3], { encoding: "utf8" });
  result.audioBytes = audio.byteLength;
  result.audioFormat = /(?:mp3|\.mp3)/i.test(info) ? "mp3" : "unknown";
  result.audioSeconds = Number(info.match(/estimated duration:\s*([\d.]+)/i)?.[1] ?? 0);
  if (result.audioFormat !== "mp3" || result.audioSeconds <= 0) throw new Error("audio_quality");
} catch (error) {
  result.error = error instanceof ProviderError ? error.code :
    error instanceof Error && ["local_fixture", "stt_quality", "translation_quality", "audio_quality"].includes(error.message) ? error.message : "local_fixture";
  process.exitCode = 1;
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log(JSON.stringify(result));
