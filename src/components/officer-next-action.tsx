"use client";

import { useState, type ReactNode } from "react";
import type { Stage } from "@/lib/track/policy";
import { interpretOfficerAction, officerActions, requestsInspectionPhoto, type OfficerIntent } from "@/lib/track/officer-intent";
import { useExperience } from "./experience-settings";
import { TrackingVoice } from "./tracking-voice";

export function OfficerNextAction({ id, stage, available, configured, pending, inspectionOutcome, canPublish }: {
  id: string; stage: Stage; available: OfficerIntent[]; configured: boolean; pending: ReactNode; inspectionOutcome?:string|null; canPublish?:boolean;
}) {
  const prefs = useExperience();
  const [selection, setSelection] = useState<OfficerIntent | null>(available[0] ?? null);
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const [photoRequired,setPhotoRequired] = useState(false);
  const [expanded,setExpanded] = useState(false);
  const selected = selection && officerActions[selection];
  const stageAction = selection === "under_verification" || selection === "assigned" || selection === "in_progress" || selection === "work_completed" || selection === "closed";

  const label = (action:OfficerIntent) => action === "under_verification" && stage !== "received" && stage !== "reopened"
    ? "Return to evidence review" : officerActions[action]?.label;
  function interpret(statement: string) {
    const suggestion = interpretOfficerAction(statement, available, inspectionOutcome, stage);
    if (suggestion.intent && available.includes(suggestion.intent)) {
      setSelection(suggestion.intent);
      if (suggestion.intent === "inspection" && requestsInspectionPhoto(statement)) setPhotoRequired(true);
      setNotice(suggestion.notice || `Understood: ${label(suggestion.intent)}. Review and confirm below.`);
    } else setNotice(suggestion.notice);
  }

  if (!available.length && stage === "closed") return null;
  return <section id={`next-action-${id}`} tabIndex={-1} className="triage-panel officer-next stack" aria-label="Next action">
    <h4>Next action</h4>
    {pending ?? (stage === "received" ? <p>Open evidence review to examine the complaint and photos.</p> :
      available.includes("assigned") ? <p>Evidence and routing decisions are recorded. Assign a resolution team to act on them.</p> :
      available.includes("inspection") ? <p>If the location or evidence is uncertain, request a site inspection or ask for more evidence.</p> : null)}
    {available.length > 1 && <>
      <div className="queue-filters">{available.map((action) => <button key={action} type="button" className="button button-outline button-small"
        aria-pressed={selection === action} onClick={() => { setSelection(action); setNotice(""); }}>{label(action)}</button>)}</div>
    </>}
    {pending && available.length === 1 && available[0] === "under_verification" && stage !== "received" && stage !== "reopened" &&
      <button type="button" className="button button-outline button-small" onClick={()=>setExpanded(!expanded)}>Return to evidence review</button>}
    {available.length > 0 && (!pending || available.some((item)=>item !== "under_verification") || expanded) && <>
      <form className="review-form" method="post" action="/api/tracking" onSubmit={(event) => {
        if (!selection || !available.includes(selection) || !text.trim()) event.preventDefault();
      }}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="action" value={stageAction ? "stage" : "work"} />
        <input type="hidden" name="expected" value={stage} />
        <input type="hidden" name={stageAction ? "stage" : "method"} value={selection ?? ""} />
        <input type="hidden" name="reason" value={text.trim()} />
        <TrackingVoice id={id} purpose="officer" scope="shared" configured={configured} language={prefs?.spoken ?? "en-IN"}
          locale={prefs?.interface} label={selected ? selected.reason : "Describe the decision"} value={text} change={setText}
          disabled={false} maxLength={500} onSpeech={(result) => { if (!result.uncertain && (available.length > 1 || stage === "received")) interpret(result.transcript); }} />
        {(available.length > 1 || stage === "received") && <button type="button" className="button button-outline button-small"
          disabled={!text.trim()} onClick={() => interpret(text)}>Suggest an action</button>}
        {selection === "inspection" && <label className="checkbox-label"><input type="checkbox" name="inspectionPhoto" value="yes" checked={photoRequired} onChange={(event) => setPhotoRequired(event.target.checked)} />
          Require a photo for confirmed findings when safe to capture</label>}
        {selection === "closed" && <>
          <label className="field">Optional public closure note<textarea name="publicNote" maxLength={500} rows={2} /></label>
          {canPublish && <label className="checkbox-label"><input type="checkbox" name="publishPhoto" value="yes" />
            Approve the authorized completion photo for linked citizens</label>}
        </>}
        {!text.trim() && <p className="field-help">Add a brief note or instruction before confirming this action.</p>}
        {notice && <p role="status">{notice}</p>}
        <button type="submit" name="confirmed" value="yes" className="button button-solid"
          disabled={!selection || !available.includes(selection) || text.trim().length < (selection.startsWith("field") ? 12 : 1)}>{selection === "closed" ? "Confirm closure" : selection && available.includes(selection) ? label(selection) : "Confirm action"}</button>
      </form>
    </>}
  </section>;
}
