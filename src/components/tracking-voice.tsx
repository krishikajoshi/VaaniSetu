"use client";

import { Mic, Square, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { PermissionHelp, useExperience, WisprField } from "./experience-settings";
import { experienceCopy } from "@/lib/experience/copy";
import { Notice } from "@/components/ui";
import { canRecord, useRecorder } from "@/components/use-recorder";
import type { LanguageCode } from "@/lib/domain";
import type { Scope } from "@/lib/db/messaging";
import { errorFor, messagesFor } from "@/lib/intake/locales";
import type { Transcript } from "@/lib/intake/details";
import { trackingCopy } from "@/lib/track/copy";

const subscribe = () => () => {};
const unavailable = () => false;

export function TrackingVoice({ purpose, id, language, locale = language, scope, configured, label, value, change,
  maxLength, disabled, onSpeech, onBusy, speechPath = "/api/tracking/speech" }: {
  purpose: "officer" | "query" | "feedback" | "field"; id: string; language: LanguageCode; locale?: LanguageCode; scope?: Scope;
  configured: boolean; label: string; value: string; change: (text: string) => void; maxLength: number; disabled: boolean;
  onSpeech?: (result: Transcript) => void; onBusy?: (busy: boolean) => void;
  speechPath?: string;
}) {
  const field = useId();
  const copy = messagesFor(locale);
  const text = trackingCopy(locale);
  const canMic = useSyncExternalStore(subscribe, canRecord, unavailable);
  const recorder = useRecorder();
  const url = useRef("");
  const pending = useRef<AbortController | null>(null);
  const [clip, setClip] = useState<{ blob: Blob; url: string } | null>(null);
  const prefs = useExperience();
  const external = Boolean(prefs?.consent.includes("ai"));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [micHelp,setMicHelp] = useState(false);
  const busy = recorder.state !== "idle" || sending;

  useEffect(() => () => {
    pending.current?.abort();
    if (url.current) URL.revokeObjectURL(url.current);
  }, []);
  useEffect(() => { onBusy?.(busy); }, [busy, onBusy]);

  function discard() {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = "";
    setClip(null);
  }

  function record() {
    if (disabled) return;
    if (!canMic) { setMicHelp(true); return; }
    setMicHelp(false);
    setError("");
    void recorder.start((blob) => {
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(blob);
      setClip({ blob, url: url.current });
      if (external) void transcribe(blob);
    });
  }

  async function transcribe(blob: Blob) {
    if (!external || pending.current || disabled) return;
    const controller = new AbortController();
    pending.current = controller;
    setSending(true);
    setError("");
    try {
      const body = new FormData();
      for (const [key, value] of Object.entries({ purpose, id, language, scope: scope ?? "", micConsent: "yes",
        externalConsent: "yes", demoConsent: "agreed" })) body.set(key, value);
      body.set("audio", blob, "reply.wav");
      const response = await fetch(speechPath, { method: "POST", body, signal: controller.signal, cache: "no-store" });
      const result = await response.json();
      if (!response.ok) { setError(result.error ?? "unavailable"); return; }
      if (typeof result.transcript !== "string" || !result.transcript.trim()) { setError("unclear"); return; }
      change(result.transcript.trim().slice(0, maxLength));
      onSpeech?.(result as Transcript);
    } catch {
      if (!controller.signal.aborted) setError("network");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        if (!controller.signal.aborted) setSending(false);
      }
    }
  }

  return (
    <div className="tracking-voice">
      {configured && <div>
        <div className="review-form">
          {purpose === "feedback" && <p className="field-help">{text.voiceFeedback}</p>}
          {!external && <a href="#settings">{experienceCopy(locale).settings} · {experienceCopy(locale).processingHeading}</a>}
          <div className="triage-decisions">
            {recorder.state === "recording" ? <button type="button" className="button button-outline button-small" onClick={recorder.stop}>
              <Square size={15} aria-hidden="true" /> {copy.stop}</button> : recorder.state === "requesting" ?
              <button type="button" className="button button-outline button-small" onClick={recorder.cancel}>{copy.cancel}</button> :
              <button type="button" className="button button-outline button-small" disabled={disabled || busy} onClick={record}>
                <Mic size={15} aria-hidden="true" /> {clip ? copy.rerecord : copy.record}</button>}
          </div>
          {(micHelp || recorder.error === "micDenied" || recorder.error === "micUnavailable") &&
            <PermissionHelp device="microphone" language={locale} issue={recorder.error === "micDenied" ? "denied" :
              recorder.error === "micUnavailable" || !canMic ? "unavailable" : undefined} />}
          {busy && <p className="field-help" role="status">{sending || recorder.state === "finishing" ? text.working :
            recorder.state === "requesting" ? copy.requesting : `${copy.recording} · ${recorder.seconds}s`}</p>}
          {clip && <div className="tracking-audio">
            <audio controls preload="metadata" src={clip.url} aria-label={copy.preview} />
            <div className="triage-decisions">
              {error && <button className="button button-outline button-small" type="button" disabled={!external || busy || disabled}
                onClick={() => void transcribe(clip.blob)}>{copy.retry}</button>}
              <button className="button button-outline button-small" type="button" disabled={busy || disabled}
                onClick={discard}><Trash2 size={15} aria-hidden="true" /> {copy.discard}</button>
            </div>
          </div>}
        </div>
      </div>}
      {(error || recorder.error) && <Notice type="error">{errorFor(locale, error || recorder.error || "unavailable")}</Notice>}
      <WisprField language={locale} field={field} />
      <div className="field">
        <label htmlFor={field}>{label}</label>
        <textarea id={field} lang={language} dir="auto" rows={3} value={value} maxLength={maxLength}
          readOnly={sending || disabled} onChange={(event) => change(event.target.value)} />
      </div>
    </div>
  );
}
