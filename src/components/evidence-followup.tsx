"use client";

import { useState } from "react";
import type { LanguageCode } from "@/lib/domain";
import { experienceCopy } from "@/lib/experience/copy";
import { errorFor } from "@/lib/intake/locales";
import type { Coordinates } from "@/lib/location/model";
import type { PhotoPreview } from "@/lib/verify/model";
import { PhotoStep } from "./photo-step";
import { Notice } from "./ui";

export function EvidenceFollowup({ id, language, evaluation, pin, transcript, category }: {
  id: string; language: LanguageCode; evaluation: boolean; pin: Coordinates | null; transcript: string; category: string;
}) {
  const [photo, setPhoto] = useState<PhotoPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const copy = experienceCopy(language);

  async function send() {
    if (!photo || busy || sending) return;
    setSending(true);
    setError("");
    try {
      const response = await fetch("/api/tracking", { method: "POST", body: new URLSearchParams({
        id, action: "evidence", photoId: photo.id, confirmed: "yes",
      }), signal: AbortSignal.timeout(10000) });
      const result = await response.json();
      if (response.ok) window.location.assign(result.location);
      else setError(result.error);
    } catch { setError("network"); }
    finally { setSending(false); }
  }

  return <details className="review-details" open>
    <summary>{copy.more_evidence}</summary>
    <div className="review-form">
      <PhotoStep language={language} photo={photo} onPhoto={setPhoto} setBusy={setBusy} disabled={busy || sending}
        vision={false} evaluation={evaluation} pin={pin} transcript={transcript} category={category} />
      {error && <Notice type="error">{errorFor(language, error)}</Notice>}
      <button type="button" className="button button-solid" disabled={!photo || busy || sending} onClick={() => void send()}>
        {copy.sendEvidence}
      </button>
    </div>
  </details>;
}
