import { decideWork, methods, submitEvidence } from "@/lib/db/work";
import { readNotification } from "@/lib/db/notifications";
import { MissingPhoto, validId } from "@/lib/db/phase3";
import { changeStage, declineReopening, reviewVerification, sendFeedback, setEstimate, updatePreference } from "@/lib/db/tracking";
import { privateJson, redirectTo, sameOriginForm } from "@/lib/http";
import { hasIssue, languageCode, preferenceCookie } from "@/lib/intake/details";
import { currentActor } from "@/lib/session";
import { estimateDate, feedbackActions, stages, verificationStates } from "@/lib/track/policy";

export async function POST(request: Request) {
  const result = await sameOriginForm(request);
  if (result.status !== 200) return privateJson({ error: "invalid" }, result.status);
  const { form } = result;
  const action = form.get("action");
  const citizen = action === "preference" || action === "read" || action === "feedback" || action === "evidence";
  const role = citizen ? "citizen" : "officer";
  const json = request.headers.get("accept") === "application/json" || citizen && action !== "read";
  const id = form.get("id");

  function error(code: string, status: number) {
    return json ? privateJson({ error: code }, status) : redirectTo(`/${role}?error=${code}#${citizen ? "notifications" : "queue"}`);
  }

  try {
    const actor = await currentActor(role);
    if (!actor) return json ? error("session", 401) : redirectTo(`/demo?role=${role}`);
    if (action === "preference") {
      const language = languageCode(form.get("language"));
      if (!language) return error("invalid", 422);
      updatePreference(actor, language);
      const response = privateJson({ saved: true });
      response.headers.set("Set-Cookie", `${preferenceCookie}=${language}; Path=/; Max-Age=31536000; SameSite=Lax${result.secure ? "; Secure" : ""}`);
      return response;
    }
    if (action === "read") {
      if (id !== "all" && !validId(id)) return error("invalid", 422);
      const path = readNotification(actor, id);
      return path ? json ? privateJson({ location: path }) : redirectTo(path) : error("missing", 404);
    }
    if (!validId(id)) return error("missing", 404);
    if (action === "evidence") {
      const photo = form.get("photoId");
      if (!validId(photo) || form.get("confirmed") !== "yes") return error("invalid", 422);
      if (!submitEvidence(actor, id, photo)) return error("missing", 404);
      return privateJson({ location: `/citizen?view=tracking&feedback=1#report-${id}` });
    }
    if (action === "feedback") {
      const incident = form.get("incident");
      const choice = feedbackActions.find((choice) => choice === form.get("choice"));
      const language = languageCode(form.get("language"));
      const nonce = form.get("nonce");
      const cycle = form.get("cycle");
      const photoId = form.get("photoId");
      const body = (form.get("body") ?? "").trim().normalize("NFC");
      if (!choice || !language || !validId(incident) || !validId(nonce) || !cycle || !/^\d{1,9}$/.test(cycle) ||
        body.length > 1000 || (choice !== "confirm" && !hasIssue(body)) || (photoId && !validId(photoId)) ||
        form.get("confirmed") !== "yes") return error("invalid", 422);
      const outcome = sendFeedback(actor, id, { incident, action: choice, body, language, cycle: Number(cycle), nonce, photoId: photoId || null });
      if (outcome !== "updated") return error(outcome, outcome === "missing" ? 404 : 409);
      return privateJson({ location: `/citizen?feedback=1#report-${id}` });
    }
    const reason = form.get("reason")?.trim() ?? "";
    if (!reason || reason.length > 500 || form.get("confirmed") !== "yes") return error("reason", 422);
    let outcome;
    if (action === "stage") {
      const expected = stages.find((value) => value === form.get("expected"));
      const next = stages.find((value) => value === form.get("stage"));
      if (!expected || !next) return error("invalid", 422);
      const note = (form.get("publicNote") ?? "").trim().normalize("NFC");
      if (note.length > 500) return error("invalid",422);
      outcome = changeStage(actor,id,next,expected,reason,{sharePhoto:form.get("publishPhoto") === "yes",note});
    } else if (action === "work") {
      const method = methods.find((value)=>value===form.get("method"));
      if (!method) return error("invalid",422);
      outcome = decideWork(actor,id,method,reason,form.get("inspectionPhoto") === "yes");
    } else if (action === "verify") {
      const verification = verificationStates.find((value) => value === form.get("verification"));
      if (!verification) return error("invalid", 422);
      outcome = reviewVerification(actor, id, verification, reason);
    } else if (action === "estimate") {
      const date = form.get("estimate");
      if (date === null || (date && !estimateDate(date))) return error("invalid", 422);
      outcome = setEstimate(actor, id, date || null, reason);
    } else if (action === "decline") {
      const feedback = form.get("feedbackId");
      if (!validId(feedback)) return error("invalid", 422);
      outcome = declineReopening(actor, id, feedback, reason);
    } else return error("invalid", 422);
    if (outcome !== "updated") return error(outcome, outcome === "missing" ? 404 : 409);
    const location = `/officer?saved=1&incident=${id}#${form.get("stage") === "closed" ? "incident" : "next-action"}-${id}`;
    return json ? privateJson({ location }) : redirectTo(location);
  } catch (cause) {
    return cause instanceof MissingPhoto ? error("photoRequired", 422) : error("storage", 503);
  }
}
