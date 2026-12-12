import { pruneVoiceCache } from "@/lib/db/messaging";
import { pruneExpiredIntake } from "@/lib/db/intake";

import { prunePhase3 } from "@/lib/db/phase3";
import { prunePhase4 } from "@/lib/db/phase4-receipts";

export const dynamic = "force-dynamic";

export function GET() {
  try {
    pruneExpiredIntake();
    prunePhase3();
    prunePhase4();
    pruneVoiceCache();
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
