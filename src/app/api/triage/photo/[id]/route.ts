import sharp from "sharp";
import { validId } from "@/lib/db/phase3";
import { duplicatePreview } from "@/lib/db/triage";
import { privateJson } from "@/lib/http";
import { currentActor } from "@/lib/session";

const missing = () => privateJson({error:"missing"},404);

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const receipt = new URL(request.url).searchParams.get("receipt");
  const actor = await currentActor("citizen");
  if (!actor || !validId(id) || !validId(receipt)) return missing();
  try {
    const bytes = duplicatePreview(actor,receipt,id);
    if (!bytes) return missing();
    const preview = await sharp(bytes).resize({width:320,height:240,fit:"inside",withoutEnlargement:true})
      .jpeg({quality:62}).toBuffer();
    if (!duplicatePreview(actor,receipt,id)) return missing();
    return new Response(new Uint8Array(preview),{headers:{"Content-Type":"image/jpeg","Cache-Control":"private, no-store",
      "Cross-Origin-Resource-Policy":"same-origin","X-Content-Type-Options":"nosniff"}});
  } catch { return missing(); }
}
