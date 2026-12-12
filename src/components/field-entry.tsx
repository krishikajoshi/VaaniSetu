"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { LiveCamera } from "./live-camera";
import { TrackingVoice } from "./tracking-voice";
import { useExperience } from "./experience-settings";
import type { FieldTeam } from "@/lib/domain";
import { errorFor } from "@/lib/intake/locales";
import { imageTypes, maxPhotoBytes } from "@/lib/verify/model";
import { inspectionSuggestion } from "@/lib/track/officer-intent";
import { Notice } from "./ui";

export function FieldEntry({ id, team, configured, evaluation, nonce, photoRequired }: {
  id:string; team:FieldTeam; configured:boolean; evaluation:boolean; nonce:string; photoRequired?:boolean;
}) {
  const prefs = useExperience();
  const spoken = prefs?.spoken ?? "en-IN";
  const locale = prefs?.interface ?? "en-IN";
  const [body,setBody] = useState("");
  const [photo,setPhoto] = useState("");
  const [sharing,setSharing] = useState(false);
  const [busy,setBusy] = useState(false);
  const [dictating,setDictating] = useState(false);
  const sending = useRef(false);
  const [translate,setTranslate] = useState(false);
  const [outcome,setOutcome] = useState("");
  const [suggestion,setSuggestion] = useState("");
  const [mode,setMode] = useState<"progress"|"submit">("progress");
  const [error,setError] = useState("");
  const repair = team === "resolution";
  const base = `/api/field/${team}/${id}`;
  const blocked = busy || dictating;

  async function upload(file:Blob, details:Record<string,string>) {
    if (!sharing || file.size > maxPhotoBytes) { setError("photoInvalid"); return; }
    setError("");
    setBusy(true);
    try {
      const form = new FormData();
      form.set("photo",file,"demo-evidence." + (file.type.split("/")[1] || "jpg"));
      form.set("photoConsent","yes");
      Object.entries(details).forEach(([name,value])=>form.set(name,value));
      const response = await fetch(base + "/photo",{method:"POST",body:form,signal:AbortSignal.timeout(30000)});
      const data = await response.json();
      if (!response.ok || !data.photo) { setError(data.error ?? "photoInvalid"); return; }
      setPhoto(data.photo);
    } catch { setError("network"); }
    finally { setBusy(false); }
  }

  const completing = repair && mode === "submit";
  const needsPhoto = completing || !repair && Boolean(photoRequired) && outcome === "confirmed";

  return <form className="review-form" method="post" action={base + "/update"} onSubmit={(event)=>{
    if (blocked || sending.current) event.preventDefault();
    else sending.current = true;
  }}>
    <input type="hidden" name="language" value={spoken} />
    <input type="hidden" name="nonce" value={nonce} />
    <input type="hidden" name="body" value={body.trim()} />
    <input type="hidden" name="photo" value={photo} />
    <input type="hidden" name="confirmed" value="yes" />
    {!configured && <p className="field-help">Live transcription is unavailable. Use text or application-level dictation.</p>}
    {repair && <div className="queue-filters" aria-label="Report type">
      <button type="button" className="button button-outline" aria-pressed={mode === "progress"} disabled={blocked}
        onClick={()=>{if (mode !== "progress") {setMode("progress");setBody("");}}}>Progress update</button>
      <button type="button" className="button button-outline" aria-pressed={mode === "submit"} disabled={blocked}
        onClick={()=>{if (mode !== "submit") {setMode("submit");setBody("");}}}>Completion report</button>
    </div>}
    <TrackingVoice id={id} purpose="field" speechPath={base + "/speech"} configured={configured} language={spoken} locale={locale}
      label={repair ? completing ? "Describe the completed work" : "Describe the latest progress" : "What did you observe at the site?"}
      value={body} change={(text)=>{setBody(text);setSuggestion("");}}
      onSpeech={(result)=>{if (!repair && !result.uncertain) setSuggestion(inspectionSuggestion(result.transcript) ?? "");}}
      maxLength={1000} disabled={busy} onBusy={setDictating} />
    {repair ? <>
      <p className="field-help">Progress and completion text is shared with citizens on this ticket. Use synthetic or authorized information.</p>
      {prefs?.consent.includes("ai") && <label className="checkbox-label"><input type="checkbox" name="translateConsent" value="yes"
        checked={translate} onChange={(event)=>setTranslate(event.target.checked)} />Allow Sarvam to translate and read this update aloud for citizens.</label>}
      {completing && <label className="checkbox-label"><input type="checkbox" name="shareCompletionPhoto" value="yes" />
        Allow the reviewing officer to share the completion photo with linked citizens</label>}
    </> : <label className="field">Inspection outcome
      <select name="outcome" value={outcome} onChange={(event)=>setOutcome(event.target.value)}>
        <option value="">Select the recorded outcome</option>
        <option value="confirmed">Issue confirmed</option>
        <option value="not_found">Issue not found</option>
        <option value="inconclusive">Inconclusive</option>
      </select></label>}
    {suggestion && !repair && <button type="button" className="button button-outline button-small field-progress"
      onClick={()=>{setOutcome(suggestion);setSuggestion("");}}>
      Use suggested outcome · {suggestion === "confirmed" ? "Issue confirmed" : suggestion === "not_found" ? "Issue not found" : "Inconclusive"}
    </button>}
    {(!repair || completing) && <fieldset className="review-form processing-consent">
      <legend>{repair ? "Completion evidence (required)" : photoRequired ? "Photo required for confirmed findings" : "Inspection evidence (optional)"}</legend>
      <p className="field-help">Use a safe vantage point. Keep faces, house numbers and other personal information out of the frame. Evidence is visible to this team and reviewing officers.</p>
      <label className="checkbox-label"><input type="checkbox" checked={sharing} onChange={(event)=>setSharing(event.target.checked)} />
        I am authorized to share this demonstration photo.</label>
      <div className="triage-decisions">
        <LiveCamera language={locale} consent={prefs?.consent ?? []} sharing={sharing} blocked={blocked || !sharing}
          challengePath={base + "/capture"} onPhoto={upload} onBusy={setBusy} onError={setError} />
        {evaluation && <label className="button button-outline photo-input">Upload test photo (hackathon evaluation only)
          <input type="file" aria-label="Upload test photo (hackathon evaluation only)" accept={imageTypes.join(",")} disabled={blocked || !sharing} onChange={(event)=>{
            const file = event.target.files?.[0];
            event.target.value="";
            if (file) void upload(file,{source:"evaluation"});
          }} /></label>}
      </div>
      {photo && <div><p role="status">Photo attached successfully.</p><Image unoptimized className="field-evidence" src={`/api/field/${team}/${photo}/photo`} alt="Staged field evidence"
        width={320} height={200} /><button type="button" className="button button-outline button-small" onClick={()=>setPhoto("")}>Remove photo from report</button></div>}
    </fieldset>}
    {error && <Notice type="error">{errorFor(locale,error)}</Notice>}
    {!repair && !outcome && <p className="field-help">Choose the recorded outcome. Select Inconclusive if you could not verify the issue.</p>}
    {needsPhoto && !photo && <p className="field-help">Attach the required photo before submitting this report.</p>}
    <button className="button button-solid field-progress" type="submit" name="action" value={repair ? mode : "submit"}
      disabled={blocked || !body.trim() || (!repair && !outcome) || needsPhoto && !photo}>
      {repair && !completing ? "Send progress update" : `Submit ${repair ? "completion report" : "inspection report"} for officer review`}
    </button>
  </form>;
}
