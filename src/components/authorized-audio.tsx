"use client";

import { LockKeyhole } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { readRecording, RecordingPlayer, type Recording } from "./saved-audio";

export function AuthorizedAudio({ endpoint }: { endpoint: string }) {
  const [audio, setAudio] = useState<Recording | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => {
    request.current?.abort();
  }, []);

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const input = event.currentTarget;
    const code = new FormData(input).get("code");
    if (typeof code !== "string" || !code) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setPending(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST", body: new URLSearchParams({ action: "play", code }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]), cache: "no-store",
      });
      if (!response.ok) { setError("Recording access was denied or the recording has expired."); return; }
      const clip = await readRecording(response);
      if (controller.signal.aborted) return;
      setAudio(clip);
      input.reset();
    } catch {
      if (!controller.signal.aborted) setError("The recording could not be loaded.");
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <details className="review-details">
      <summary><LockKeyhole size={16} aria-hidden="true" /> Authorized demo recording</summary>
      <form className="review-form" onSubmit={unlock}>
        <label className="field">Officer audio access code
          <input name="code" type="password" maxLength={256} required autoComplete="off" />
        </label>
        <button type="submit" className="button button-outline" disabled={pending}>{pending ? "Checking access…" : "Unlock recording"}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {audio && <RecordingPlayer recording={audio} label="Authorized demo recording"
        onExpiry={() => { setAudio(null); setError("The recording has expired."); }}
        onError={() => { setAudio(null); setError("The browser could not play this recording."); }} />}
    </details>
  );
}
