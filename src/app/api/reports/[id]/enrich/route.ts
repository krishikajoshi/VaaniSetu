import { intelligence } from "@/lib/ai/sarvam";
import { takeAiBudget } from "@/lib/db/intake";
import { validId } from "@/lib/db/phase3";
import { database } from "@/lib/db/sqlite";
import { privateJson, redirectTo, sameOriginForm } from "@/lib/http";
import { complaintTitle } from "@/lib/intake/details";
import type { Category, LanguageCode } from "@/lib/domain";
import { currentActor, experienceFor } from "@/lib/session";

const pending = new Set<string>();

export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
  const {id} = await params;
  const input = await sameOriginForm(request);
  if (input.status !== 200) return privateJson({error:"invalid"},input.status);
  const actor = await currentActor("citizen");
  if (!actor || !validId(id)) return privateJson({error:"missing"},404);
  const db = database();
  const report = db.prepare(`SELECT transcript,language,report_category AS category,english_translation AS translation,ai_summary AS summary
    FROM reports WHERE id=? AND reporter_id=?`).get(id,actor.id) as
    {transcript:string;language:LanguageCode;category:Category|null;translation:string|null;summary:string|null} | undefined;
  if (!report) return privateJson({error:"missing"},404);
  const back = (error = "") => redirectTo(`/citizen?view=tracking${error ? "&error="+error : ""}#report-${id}`);
  if (input.form.get("consent") !== "yes" || !(await experienceFor(actor)).consent.includes("ai")) return back("consent");
  const provider = intelligence();
  if (!provider) return back("notConfigured");
  if (report.summary && (report.language === "en-IN" || report.translation)) return back();
  if (pending.has(id) || !takeAiBudget(actor,2,"enrichment")) return back("limited");
  pending.add(id);
  try {
    const [analysis,translated] = await Promise.allSettled([
      report.summary ? Promise.resolve(null) : provider.analyze({...report,city:"",location:""}),
      report.translation || report.language === "en-IN" ? Promise.resolve(null) : provider.translate(report.transcript,report.language,"en-IN"),
    ]);
    if (!(await experienceFor(actor)).consent.includes("ai")) return back("consent");
    const summary = report.summary ?? (analysis.status === "fulfilled" ? analysis.value?.summary ?? null : null);
    const translation = report.translation ?? (translated.status === "fulfilled" ? translated.value : null);
    const ready = Boolean(summary && (translation || report.language === "en-IN"));
    db.prepare(`UPDATE reports SET english_translation=COALESCE(english_translation,?), ai_summary=COALESCE(ai_summary,?),
      title=COALESCE(title,?), analysis_state=? WHERE id=? AND reporter_id=?`)
      .run(translation,summary,complaintTitle(translation ?? report.transcript,report.category),ready ? "ready" : "unavailable",id,actor.id);
    return back(ready ? "" : "unavailable");
  } finally { pending.delete(id); }
}
