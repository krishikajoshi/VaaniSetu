import { deleteReportAudio, matchesDemoAudioCode, readReportAudio, takeAiBudget } from "@/lib/db/intake";
import { audioResponse, privateJson, redirectTo, sameOriginForm } from "@/lib/http";
import { currentActor } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };
const reportId = /^[a-f\d-]{36}$/;
const missing = () => privateJson({ error: "audioAccess" }, 404);

function recording(audio: NonNullable<ReturnType<typeof readReportAudio>>, range: string | null = null) {
  const result = audioResponse(audio.audio, "audio/wav", range);
  result.headers.set("X-VaaniSetu-Audio-Expires", audio.expiresAt);
  // The standalone server may stream the body without Content-Length.
  result.headers.set("X-VaaniSetu-Audio-Length", String(audio.audio.byteLength));
  return result;
}

export async function GET(request: Request, { params }: Context) {
  const actor = await currentActor("citizen");
  const { id } = await params;
  if (!actor || !reportId.test(id)) return missing();
  const audio = readReportAudio(actor, id);
  return audio ? recording(audio, request.headers.get("range")) : missing();
}

export async function POST(request: Request, { params }: Context) {
  const result = await sameOriginForm(request);
  if (result.status !== 200) return privateJson({ error: "invalid" }, result.status);
  const { id } = await params;
  if (!reportId.test(id)) return missing();

  if (result.form.get("action") === "delete") {
    const actor = await currentActor("citizen");
    if (!actor || !deleteReportAudio(actor, id)) return missing();
    return redirectTo(`/citizen?audioDeleted=1#report-${id}`);
  }

  const actor = await currentActor("officer");
  if (!actor || !takeAiBudget(actor, 1) || !matchesDemoAudioCode(result.form.get("code"))) return missing();

  const audio = readReportAudio(actor, id);
  return audio ? recording(audio) : missing();
}
