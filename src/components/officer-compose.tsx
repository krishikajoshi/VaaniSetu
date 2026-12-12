"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { useExperience } from "./experience-settings";
import { Notice } from "@/components/ui";
import { TrackingVoice } from "@/components/tracking-voice";
import type { Scope } from "@/lib/db/messaging";
import { languages, maxOfficerMessage, type LanguageCode } from "@/lib/domain";
import { hasIssue, languageCode, needsLanguageReview } from "@/lib/intake/details";

export function OfficerCompose({ scope, id, configured }: { scope: Scope; id: string; configured: boolean }) {
  const router = useRouter();
  const prefs = useExperience();
  const [language, setLanguage] = useState<LanguageCode>(prefs?.spoken ?? "en-IN");
  const [body, setBody] = useState("");
  const [detected, setDetected] = useState<string | null>(null);
  const [languageConfirmed, setLanguageConfirmed] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [consent, setConsent] = useState(false);
  const [clipVersion, resetClip] = useState(0);
  const [recording, setRecording] = useState(false);
  const [request, setRequest] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const nonce = useRef<string | null>(null);
  const confirmLanguage = needsLanguageReview(body, language, detected);
  const sending = request === "sending";

  function change(next: string) {
    setBody(next);
    setDetected(null);
    setLanguageConfirmed(false);
    setConfirmed(false);
    setRequest("idle");
    nonce.current = null;
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmed || !hasIssue(body) || (confirmLanguage && !languageConfirmed) || sending || recording) return;
    nonce.current ??= crypto.randomUUID();
    setRequest("sending");
    try {
      const response = await fetch("/api/messages", { method: "POST", body: new URLSearchParams({
        target: id, scope, language, body, nonce: nonce.current, confirmed: "yes",
        languageConfirmed: languageConfirmed ? "yes" : "no", externalConsent: consent ? "yes" : "no",
      }), signal: AbortSignal.timeout(12_000) });
      if (!response.ok) { setRequest("error"); return; }
      change("");
      resetClip((version) => version + 1);
      setRequest("sent");
      router.refresh();
    } catch { setRequest("error"); }
  }

  return (
    <details className="review-details tracking-compose">
      <summary>{scope === "shared" ? "Send a shared incident update" : "Send a private reply"}</summary>
      <form className="review-form" onSubmit={send}>
        <p className="field-help">{scope === "shared" ? "All linked citizens can read this update. Use fictional details." :
          "Only this citizen and authorized simulated officers can read this reply."}</p>
        <label className="field">Response language
          <select value={language} disabled={sending || recording} onChange={(event) => {
            const next = languageCode(event.target.value);
            if (next) { setLanguage(next); setLanguageConfirmed(false); setConfirmed(false); nonce.current = null; }
          }}>
            {languages.map(({ code, native }) => <option key={code} value={code} lang={code}>{native}</option>)}
          </select>
        </label>
        <TrackingVoice key={clipVersion} purpose="officer" scope={scope} id={id} language={language} locale={prefs?.interface ?? "en-IN"} configured={configured}
          label="Response text" value={body} change={change} maxLength={maxOfficerMessage} disabled={sending}
          onBusy={setRecording} onSpeech={(result) => setDetected(result.detected)} />
        {confirmLanguage && <label className="checkbox-label"><input type="checkbox" checked={languageConfirmed} disabled={sending}
          onChange={(event) => setLanguageConfirmed(event.target.checked)} />I checked the selected response language and the edited transcript.</label>}
        {configured && prefs?.consent.includes("ai") && <label className="checkbox-label"><input type="checkbox" checked={consent} disabled={sending}
          onChange={(event) => { setConsent(event.target.checked); setConfirmed(false); nonce.current = null; }} />
          Allow Sarvam to translate and synthesize this fictional response.</label>}
        <label className="checkbox-label"><input type="checkbox" checked={confirmed} disabled={sending || recording}
          onChange={(event) => setConfirmed(event.target.checked)} />I reviewed the response and confirm sending it.</label>
        {request === "sent" && <Notice type="success">Response sent.</Notice>}
        {request === "error" && <Notice type="error">Could not send this response. Check the details and try again.</Notice>}
        <button type="submit" className="button button-solid button-small"
          disabled={!confirmed || !hasIssue(body) || confirmLanguage && !languageConfirmed || sending || recording}>
          {sending ? "Sending…" : "Send response"}
        </button>
      </form>
    </details>
  );
}
