"use client";

import { Headphones } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { inspectWav, maxAudioBytes } from "@/lib/intake/wav";
import type { LanguageCode } from "@/lib/domain";
import { experienceCopy } from "@/lib/experience/copy";

export type Recording = { file: Blob; seconds: number; expires: number };

export async function readRecording(response: Response): Promise<Recording> {
  if (response.status === 404) throw new Error("unavailable");
  if (!response.ok) throw new Error("network");
  const expires = Date.parse(response.headers.get("X-VaaniSetu-Audio-Expires") ?? "");
  if (!Number.isFinite(expires) || expires <= Date.now()) throw new Error("unavailable");
  const length = Number(response.headers.get("X-VaaniSetu-Audio-Length") ?? response.headers.get("Content-Length"));
  if (response.headers.get("Content-Type") !== "audio/wav" || !Number.isSafeInteger(length) || length < 46 || length > maxAudioBytes)
    throw new Error("invalid");
  const bytes = await response.arrayBuffer();
  const details = inspectWav(new Uint8Array(bytes));
  if (!details || bytes.byteLength !== length) throw new Error("invalid");
  return { file: new Blob([bytes], { type: "audio/wav" }), expires, seconds: details.seconds };
}

export function RecordingPlayer({ recording, label, onExpiry, onError }: {
  recording: Recording; label: string; onExpiry: () => void; onError: () => void;
}) {
  const [url, setUrl] = useState("");
  const callbacks = useRef({ onExpiry, onError });
  useEffect(() => { callbacks.current = { onExpiry, onError }; }, [onExpiry, onError]);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(recording.file);
    const load = window.setTimeout(() => setUrl(objectUrl), 0);
    const timer = window.setTimeout(() => callbacks.current.onExpiry(), Math.max(0, recording.expires - Date.now()));
    const checkExpiry = () => { if (Date.now() >= recording.expires) callbacks.current.onExpiry(); };
    document.addEventListener("visibilitychange", checkExpiry);
    return () => {
      clearTimeout(load);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkExpiry);
      URL.revokeObjectURL(objectUrl);
    };
  }, [recording]);

  return url ? <audio className="intake-audio" controls preload="metadata" aria-label={label} src={url}
    onLoadedMetadata={(event) => {
      const duration = event.currentTarget.duration;
      if (!Number.isFinite(duration) || Math.abs(duration - recording.seconds) > 0.25) callbacks.current.onError();
    }} onPlay={() => { if (Date.now() >= recording.expires) callbacks.current.onExpiry(); }}
    onError={() => callbacks.current.onError()} /> : null;
}

export function SavedAudio({ endpoint, language }: { endpoint: string; language: LanguageCode }) {
  const t = experienceCopy(language);
  const active = useRef<AbortController | null>(null);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => active.current?.abort(), []);

  async function load() {
    if (active.current) return;
    const control = new AbortController();
    active.current = control;
    setPending(true);
    setError("");
    try {
      const response = await fetch(endpoint, { cache: "no-store", credentials: "same-origin",
        signal: AbortSignal.any([control.signal, AbortSignal.timeout(10000)]) });
      const audio = await readRecording(response);
      if (!control.signal.aborted) setRecording(audio);
    } catch (issue) {
      if (!control.signal.aborted) setError(issue instanceof Error ? issue.message : "network");
    } finally {
      active.current = null;
      if (!control.signal.aborted) setPending(false);
    }
  }

  function fail(reason: string) {
    setRecording(null);
    setError(reason);
  }

  return <div className="saved-recording">
    {recording ? <RecordingPlayer recording={recording} label={t.savedRecording}
      onError={() => fail("invalid")} onExpiry={() => fail("unavailable")} /> :
      <button type="button" className="button button-outline button-small" onClick={() => void load()} disabled={pending}>
        <Headphones size={16} aria-hidden="true" />{pending ? t.checking : t.loadRecording}
      </button>}
    {error && <p role="alert">{error === "unavailable" ? t.recordingUnavailable : t.recordingError}</p>}
  </div>;
}
