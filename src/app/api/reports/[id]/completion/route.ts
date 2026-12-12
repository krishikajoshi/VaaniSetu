import { citizenClosure } from "@/lib/db/tracking";
import { validId } from "@/lib/db/phase3";
import { privateJson } from "@/lib/http";
import { currentActor } from "@/lib/session";

export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}) {
  const {id}=await params;
  const actor=await currentActor("citizen");
  const bytes=actor && validId(id) ? citizenClosure(actor,id,true)?.bytes : null;
  return bytes ? new Response(bytes,{headers:{"Content-Type":"image/jpeg","Cache-Control":"private, no-store",
    "X-Content-Type-Options":"nosniff","Cross-Origin-Resource-Policy":"same-origin"}}) : privateJson({error:"missing"},404);
}
