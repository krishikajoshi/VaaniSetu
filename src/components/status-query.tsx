"use client";

import { useEffect, useRef, useState } from "react";
import { useExperience } from "./experience-settings";
import { TrackingVoice } from "@/components/tracking-voice";
import { Notice } from "@/components/ui";
import type { LanguageCode } from "@/lib/domain";
import { errorFor } from "@/lib/intake/locales";
import { trackingCopy } from "@/lib/track/copy";

export function StatusQuery({ reportId, language, voice, configured }: { reportId: string; language: LanguageCode; voice: LanguageCode; configured: boolean }) {
  const copy = trackingCopy(language);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [targets,setTargets] = useState<("photo"|"again")[]>([]);
  const [answeredQuestion,setAnsweredQuestion] = useState("");
  const consent = Boolean(useExperience()?.consent.includes("ai"));
  const [audio, setAudio] = useState("");
  const [loading, setLoading] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [error, setError] = useState("");
  const url = useRef("");
  useEffect(() => () => { if (url.current) URL.revokeObjectURL(url.current); }, []);

  function discardAudio() {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = "";
    setAudio("");
  }

  async function check(action: "query" | "speak", input = question) {
    if (loading || (action === "speak" && !consent)) return;
    setLoading(true);
    setError("");
    try {
      const send = (action:string) => fetch(`/api/tracking/status/${reportId}`, { method:"POST",
        body:new URLSearchParams({action,question:input,externalConsent:consent ? "yes" : "no"}),
        signal:AbortSignal.timeout(22_000),cache:"no-store" });
      discardAudio();

      if (action === "query") {
        const response = await send("query");
        if (!response.ok) { setError((await response.json()).error ?? "unavailable"); return; }
        const result = await response.json();
        setAnswer(result.answer);
        setAnsweredQuestion(input);
        setTargets(result.targets ?? []);
      }
      if (configured && consent) {
        const response = await send("speak");
        if (!response.ok) { setError((await response.json()).error ?? "unavailable"); return; }
        url.current = URL.createObjectURL(await response.blob());
        setAudio(url.current);
      }
    } catch { setError("network"); }
    finally { setLoading(false); }
  }

  return (
    <details className="review-details">
      <summary>{copy.query}</summary>
      <div className="review-form">
        <TrackingVoice purpose="query" id={reportId} locale={language} language={voice} configured={configured} label={copy.question}
          value={question} change={setQuestion} maxLength={500} disabled={loading} onBusy={setVoiceBusy} onSpeech={(result)=>{if (!result.uncertain) void check("query",result.transcript);}} />
        <button type="button" className="button button-outline button-small" onClick={() => void check("query")}
          disabled={loading || voiceBusy}>{copy.checkStatus}</button>
        <p className="tracking-answer" aria-live="polite">{answer}</p>
        {targets.map((target) => <a key={target} className="button button-outline button-small" href={target === "photo" ? `#repair-evidence-${reportId}` : `/citizen?again=${reportId}#new-report`}>
          {target === "photo" ? "View approved completion photo" : copy.reportAgain}</a>)}
        {answer && configured && <>
          {!consent && <a href="#settings">{copy.speakConsent}</a>}
          {audio ? <div className="tracking-audio"><audio src={audio} controls preload="metadata" aria-label={copy.hearStatus}
            onError={()=>{discardAudio();setError("unavailable");}}
 /></div> : error &&
            <button type="button" className="button button-outline button-small" disabled={!consent || loading || voiceBusy}
              onClick={() => void check("speak",answeredQuestion)}>{copy.hearStatus}</button>}
        </>}
        {loading && <p className="field-help" role="status">{copy.working}</p>}
        {error && <Notice type="error">{errorFor(language, error)}</Notice>}
      </div>
    </details>
  );
}
