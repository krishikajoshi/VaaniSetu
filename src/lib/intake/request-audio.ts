import { inspectWav, maxAudioBytes } from "./wav";

export async function readWav(value: unknown) {
  if (!(value instanceof File) || value.type !== "audio/wav" || value.size > maxAudioBytes) return null;
  const data = new Uint8Array(await value.arrayBuffer());
  return inspectWav(data) ? data : null;
}
