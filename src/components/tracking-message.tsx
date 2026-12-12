"use client";

import { useEffect, useRef, useState } from "react";
import type { MessageView } from "@/lib/db/messaging";
import type { LanguageCode } from "@/lib/domain";
import { messagesFor } from "@/lib/intake/locales";
import { trackingCopy, trackingDate } from "@/lib/track/copy";
import { teamUpdateLabel } from "@/lib/track/operations";

export function TrackingMessage({ initial, language, locale = language, configured }: { initial: MessageView; language: LanguageCode; locale?: LanguageCode; configured: boolean }) {
  const [updated, setMessage] = useState<MessageView | null>(null);
  const message = updated ?? initial;
  const [busy, setBusy] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [error, setError] = useState(false);
  const [audioReady, setAudioReady] = useState(false);
  const [audioLoad, setAudioLoad] = useState(0);
  const player = useRef<HTMLAudioElement>(null);
  const loadTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(loadTimer.current), []);
  const article = useRef<HTMLElement>(null);
  const copy = trackingCopy(locale);
  const source = `/api/messages/${message.id}/audio?language=${language}`;
  const canRetryTranslation = configured && [message.translationStatus,message.englishStatus].includes("unavailable");
  const pending = [message.translationStatus,message.englishStatus,message.audioStatus].includes("pending");
  useEffect(() => {
    if (!configured || !pending || busy || !article.current) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let polls = 0;
    let failures = 0;
    const deadline = Date.now() + 100_000;
    async function poll() {
      if (controller.signal.aborted) return;
      try {
        const result = await fetch(`/api/messages/${initial.id}`,{method:"POST",cache:"no-store",
          body:new URLSearchParams({action:"auto",language}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(40_000)])});
        if (!result.ok) throw new Error();
        const {message:next} = await result.json() as {message:MessageView};
        if (controller.signal.aborted) return;
        setMessage(next);
        failures = 0;
        setError(false);
        if (![next.translationStatus,next.englishStatus,next.audioStatus].includes("pending")) return;
      } catch { failures++; }
      if (++polls < 11 && failures < 2 && Date.now() < deadline && !controller.signal.aborted) timer = setTimeout(poll,7000);
      else if (!controller.signal.aborted) setError(true);
    }
    const observer = new IntersectionObserver(([entry])=>{
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void poll();
    });
    observer.observe(article.current);
    return () => { observer.disconnect(); controller.abort(); clearTimeout(timer); };
  },[initial.id,language,configured,pending,busy]);

  async function request(action: "translate" | "audio") {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(`/api/messages/${message.id}`, { method: "POST",
        body: new URLSearchParams({ action, language }), signal: AbortSignal.timeout(40_000), cache: "no-store" });
      if (!response.ok) { setError(true); return; }
      const data = await response.json() as { message: MessageView };
      setMessage(data.message);
      if (action === "audio") {
        clearTimeout(loadTimer.current);
        loadTimer.current = undefined;
        setAudioReady(false);
        setAudioError(false);
        setAudioLoad((attempt)=>attempt+1);
      }
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  function audioFailed() {
    clearTimeout(loadTimer.current);
    setAudioReady(false);
    setAudioError(true);
  }

  function loadAudio() {
    if (loadTimer.current) return;
    loadTimer.current = setTimeout(audioFailed,12_000);
    player.current?.load();
  }

  return (
    <article ref={article} className="tracking-message">
      <div className="tracking-meta"><strong>{message.scope === "shared" ? copy.shared : copy.private}</strong>
        <time dateTime={message.at}>{trackingDate(locale, message.at)}</time></div>
      {message.preferred && language !== message.language && <>
        <p className="report-label">{copy.preferred}</p><p lang={language} dir="auto">{message.preferred}</p>
      </>}
      <p className="report-label">{copy.original} · {message.origin ? teamUpdateLabel(locale, message.origin) : copy.officer}</p>
      <p lang={message.language} dir="auto">{message.body}</p>
      {message.language !== "en-IN" && language !== "en-IN" && <>
        <p className="report-label">{messagesFor(locale).translation}</p>
        {message.english ? <p lang="en-IN" dir="auto">{message.english}</p> : <p className="field-help">{copy[message.englishStatus]}</p>}
      </>}
      {language !== message.language && !message.preferred && <p className="field-help">{copy.translationStatus} · {copy[message.translationStatus]}</p>}
      {canRetryTranslation && <button type="button" disabled={busy} className="button button-outline button-small" onClick={() => void request("translate")}>
        {copy.retryTranslation}</button>}
      <div className="tracking-audio">
        {message.audioStatus === "ready" && !audioError ? <>
          <audio ref={player} key={audioLoad} src={source} controls preload="metadata" aria-label={copy.spoken}
            onPlay={(event)=> {
              if (!audioReady && event.currentTarget.readyState < 1 && !loadTimer.current)
                loadTimer.current = setTimeout(audioFailed,12_000);
            }}
            onLoadedMetadata={(event)=>{
              clearTimeout(loadTimer.current);
              loadTimer.current = undefined;
              const duration = event.currentTarget.duration;
              if (Number.isFinite(duration) && duration > 0) setAudioReady(true);
              else audioFailed();
            }} onError={audioFailed} />
          {!audioReady && <button type="button" className="button button-outline button-small" onClick={loadAudio}>{copy.loadAudio}</button>}
          </> : <>
          <p className="field-help">{copy.spoken} · {copy[audioError ? "unavailable" : message.audioStatus]}</p>
          {configured && (audioError || error && pending || message.audioStatus === "unavailable") && message.audioStatus !== "needsConsent" &&
            <button type="button" disabled={busy} className="button button-outline button-small" onClick={() => void request("audio")}>
              {copy.retryAudio}
            </button>}
        </>}
      </div>
      <span role="status" className="field-help">{busy ? copy.working : error ? copy.unavailable : ""}</span>
    </article>
  );
}
