export const maxAudioSeconds = 28;
export const maxAudioBytes = 44 + maxAudioSeconds * 48_000 * 2;

export function encodeWav(chunks: readonly Float32Array[], rate: number) {
  const frames = Math.min(maxAudioSeconds * rate, chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  const bytes = new Uint8Array(44 + frames * 2);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, value: string) => bytes.set(new TextEncoder().encode(value), offset);
  write(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, frames * 2, true);
  let offset = 44;
  for (const chunk of chunks) {
    for (const sample of chunk) {
      if (offset === bytes.length) return bytes;
      const bounded = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, bounded * (bounded < 0 ? 32768 : 32767), true);
      offset += 2;
    }
  }
  return bytes;
}

export function inspectWav(bytes: Uint8Array) {
  if (bytes.length < 46 || bytes.length > maxAudioBytes) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const matches = (offset: number, value: string) => [...value].every((char, index) => bytes[offset + index] === char.charCodeAt(0));
  const rate = view.getUint32(24, true);
  const data = view.getUint32(40, true);
  if (!matches(0, "RIFF") || !matches(8, "WAVEfmt ") || !matches(36, "data") ||
    view.getUint32(4, true) !== bytes.length - 8 || view.getUint32(16, true) !== 16 ||
    view.getUint16(20, true) !== 1 || view.getUint16(22, true) !== 1 ||
    ![8000, 16000, 22050, 24000, 32000, 44100, 48000].includes(rate) ||
    view.getUint32(28, true) !== rate * 2 || view.getUint16(32, true) !== 2 ||
    view.getUint16(34, true) !== 16 || data !== bytes.length - 44 || data % 2 !== 0) return null;

  const seconds = data / (2 * rate);
  return seconds >= 0.25 && seconds <= maxAudioSeconds ? { seconds, rate } : null;
}
