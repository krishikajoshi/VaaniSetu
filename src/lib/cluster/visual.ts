import type { PhotoComparison } from "./model";
import type { VisionAdapter } from "@/lib/verify/vision";

const cache = new Map<string, { expires: number; result: Promise<PhotoComparison> }>();

export async function compareClusterPhotos(
  provider: VisionAdapter | null, category: string,
  first: { hash: string; bytes: Uint8Array }, second: { hash: string; bytes: Uint8Array },
  takeBudget: () => boolean,
): Promise<PhotoComparison> {
  if (first.hash === second.hash) return "exact_reuse";
  if (!provider) return "unavailable";
  const key = JSON.stringify([category, ...[first.hash, second.hash].sort()]);
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.result;
  if (!takeBudget()) return "unavailable";
  if (cache.size >= 64) cache.delete(cache.keys().next().value!);
  const entry = { expires: Date.now() + 30 * 60_000,
    result: provider.compare(first.bytes, second.bytes, category).catch(() => "unavailable" as const) };
  cache.set(key, entry);
  const outcome = await entry.result;
  if (outcome === "unavailable") entry.expires = Date.now() + 30_000;
  return outcome;
}
