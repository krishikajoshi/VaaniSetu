"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ImageUp, Trash2 } from "lucide-react";
import { LiveCamera } from "./live-camera";
import { useExperience } from "./experience-settings";
import { experienceCopy } from "@/lib/experience/copy";
import { EvidenceSummary } from "./evidence-summary";
import { evidenceDecision } from "@/lib/verify/policy";
import type { Coordinates } from "@/lib/location/model";
import { Notice } from "@/components/ui";
import { clusterCopy } from "@/lib/cluster/copy";
import { locationCopy } from "@/lib/location/copy";
import { errorFor, messagesFor } from "@/lib/intake/locales";
import type { LanguageCode } from "@/lib/domain";
import { imageTypes, maxPhotoBytes, type PhotoPreview, type VisionAssessment } from "@/lib/verify/model";

export function photoSource(id: string, officer = false) {
  return `/api/photos/${id}${officer ? "?view=officer" : ""}`;
}

export function PhotoStep({ language, photo, onPhoto, setBusy, disabled, vision, transcript, category, optional = false, evaluation = false, pin = null, assessing, onAssessing }: {
  language: LanguageCode; photo: PhotoPreview | null; onPhoto: (photo: PhotoPreview | null) => void;
  setBusy: (busy: boolean) => void; disabled: boolean; vision: boolean; optional?: boolean; evaluation?: boolean; pin?: Coordinates | null; transcript: string; category: string;
  assessing?: boolean; onAssessing?: (busy:boolean) => void;
}) {
  const c = locationCopy(language);
  const cluster = clusterCopy(language);
  const prefs = useExperience();
  const [review, setReview] = useState<{key:string; result:ReturnType<typeof evidenceDecision>} | null>(null);
  const reviewKey = JSON.stringify([photo?.id, transcript, category, pin]);
  const findings = review?.key === reviewKey ? review.result : null;
  const [consent, setConsent] = useState(false);
  const [clusterShare, setClusterShare] = useState(false);
  const [clusterCompare, setClusterCompare] = useState(false);
  
  const [note, setNote] = useState<VisionAssessment | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const upload = useRef<XMLHttpRequest | null>(null);
  const [visionBusy, setVisionBusy] = useState(false);
  const [visionError, setVisionError] = useState("");
  const assessed = useRef("");
  const auto = useRef<(id: string) => Promise<void>>(async () => {});
  const visionAllowed = vision && Boolean(prefs?.consent.includes("vision"));
  useEffect(() => {
    if (!photo || !visionAllowed || assessing || photo.vision !== "pending" || assessed.current === reviewKey) return;
    const timer = window.setTimeout(() => {
      assessed.current = reviewKey;
      void auto.current(photo.id);
    }, 0);
    return () => clearTimeout(timer);
  }, [photo, reviewKey, visionAllowed, assessing]);

  useEffect(() => () => { upload.current?.abort(); }, []);

  async function remove(id: string) {
    const response = await fetch(photoSource(id), {
      method: "POST", body: new URLSearchParams({ action: "remove" }), headers: { Accept: "application/json" },
    });
    return response.ok || response.status === 404;
  }

  async function choose(file?: Blob, extra: Record<string,string> = {}) {
    if (!file || upload.current) return;
    setError("");
    if (!consent || file.size > maxPhotoBytes || (file.type && !imageTypes.some(type => type === file.type))) {
      setError("photoInvalid");
      return;
    }
    const body = new FormData();
    body.set("photoConsent", "yes");
    body.set("handlingConsent", "yes");
    if (!optional && clusterShare) body.set("clusterShare", "yes");
    if (!optional && clusterCompare && visionAllowed) body.set("clusterCompare", "yes");
    body.set("photo", file, file instanceof File ? file.name : "capture.jpg");
    Object.entries(extra).forEach(([key,value])=>body.set(key,value));
    const xhr = new XMLHttpRequest();
    upload.current = xhr;
    setBusy(true);
    setProgress(0);
    xhr.open("POST", "/api/photos");
    xhr.responseType = "json";
    xhr.timeout = 30_000;
    xhr.upload.onprogress = ({ lengthComputable, loaded, total }) => { if (lengthComputable) setProgress(Math.floor(100 * loaded / total)); };
    await new Promise<void>((resolve) => {
    const finish = () => { upload.current = null; setBusy(false); setProgress(null); resolve(); };
    xhr.onerror = xhr.ontimeout = () => { setError("network"); finish(); };
    xhr.onabort = finish;
    xhr.onload = () => {
      if (xhr.status === 201 && xhr.response?.photo) {
        onPhoto(xhr.response.photo);
        if (!visionAllowed) void checkEvidence(xhr.response.photo.id);
        setNote(null);
        if (photo) void remove(photo.id).catch(() => {});
      } else setError(xhr.response?.error ?? "photoInvalid");
      finish();
    };
    xhr.send(body);
    });
  }

  async function checkEvidence(id: string) {
    try {
      const response = await fetch(photoSource(id), {method:"POST", body:new URLSearchParams({
        action:"inspect", description:transcript, category, pin:JSON.stringify(pin),
      }), signal:AbortSignal.timeout(8000)});
      if (response.ok) setReview({key:JSON.stringify([id,transcript,category,pin]),result:(await response.json()).decision});
    } catch { /* Optional preview. Submission rechecks the evidence. */ }
  }

  async function assess(id: string) {
    if (!visionAllowed) return;
    setVisionBusy(true);
    setVisionError("");
    (onAssessing ?? setBusy)(true);
    try {
      const response = await fetch(photoSource(id), { method: "POST",
        body: new URLSearchParams({ action: "assess", consent: "yes", description: transcript,
          category, pin: JSON.stringify(pin), demoConsent: "agreed" }),
        signal: AbortSignal.timeout(17_000),
      });
      const result = await response.json();
      if (!response.ok) { setVisionError(result.error ?? "visionOff"); void checkEvidence(id); return; }
      onPhoto(result.photo);
      setNote(result.assessment);
      await checkEvidence(id);
    } catch { setVisionError("network"); }
    finally { setVisionBusy(false); (onAssessing ?? setBusy)(false); }
  }
  useEffect(() => { auto.current = assess; });

  async function removeCurrent() {
    if (!photo) return;
    setBusy(true);
    setError("");
    try {
      if (await remove(photo.id)) { onPhoto(null); setNote(null); setVisionError(""); }
      else setError("storage");
    } catch { setError("network"); }
    finally { setBusy(false); }
  }

  return (
    <section className="photo-step" aria-label={c.evidence}>
      <Notice>{c.safety}</Notice>
      {!photo && <>
        <label className="checkbox-label"><input type="checkbox" checked={consent} disabled={disabled} onChange={(e) => setConsent(e.target.checked)} />{cluster.handlingConsent}</label>
        {!optional && <label className="checkbox-label"><input type="checkbox" checked={clusterShare} disabled={!consent || disabled}
          onChange={(e) => setClusterShare(e.target.checked)} />{cluster.previewConsent}</label>}
        {!optional && visionAllowed && <label className="checkbox-label"><input type="checkbox" checked={clusterCompare} disabled={!consent || disabled}
          onChange={(e) => setClusterCompare(e.target.checked)} />{cluster.comparisonConsent}</label>}
      </>}
      <div className="form-footer">
        <LiveCamera consent={prefs?.consent ?? []} language={language} sharing={consent} blocked={disabled || Boolean(assessing) || visionBusy}
          onError={setError} onBusy={setBusy} onPhoto={choose} />
        {evaluation && <label className="button button-outline photo-input"><ImageUp size={17} aria-hidden="true" />
          {experienceCopy(language).uploadTest}<input type="file" aria-label={experienceCopy(language).uploadTest} aria-describedby="evaluation-photo-policy"
            accept={imageTypes.join(",")} disabled={!consent || disabled || assessing || visionBusy}
            onChange={(e) => { void choose(e.currentTarget.files?.[0],{source:"evaluation"}); e.currentTarget.value = ""; }} />
        </label>}
      </div>
      {evaluation && <p id="evaluation-photo-policy" className="field-help">{experienceCopy(language).evaluation}</p>}
      {progress !== null && <div role="status"><p>{c.uploadWorking}</p><progress max={100} value={progress} aria-label={c.uploadWorking} /></div>}
      {error && <Notice type="error">{Object.hasOwn(c, error) ? c[error as keyof typeof c] : errorFor(language, error)}</Notice>}
      {photo ? <div className="location-box">
        <Image src={photoSource(photo.id)} width={photo.width} height={photo.height} unoptimized className="report-photo" alt={c.evidence} />
        <p>{photo.source === "evaluation" ? experienceCopy(language).evaluation : c.evidence}
          {photo.accuracy !== undefined && ` · ±${photo.accuracy} m`}</p>
        {photo.captureLocation && photo.captureLocation !== "sample" && <p>{c[photo.captureLocation]}</p>}
        {findings && <EvidenceSummary decision={findings} language={language} />}
        {!findings && !visionBusy && !assessing && <button type="button" className="button button-outline button-small" onClick={() => void checkEvidence(photo.id)}>{c.checked}</button>}
        <p className="field-help">{c.metadata} · {photo.gps ? c.metadataYes : c.metadataNo}</p>
        <p>{photo.vision === "assessed" ? c.visionDone : photo.vision === "pending" ? c.visionPending : c.visionOff}</p>
        {note && <p lang="en">{note.note}</p>}
        {(visionBusy || assessing) && <p role="status">{messagesFor(language).analyzing}</p>}
        {visionError && <Notice type="error">{Object.hasOwn(c, visionError) ? c[visionError as keyof typeof c] : errorFor(language, visionError)}</Notice>}
        {vision && <>
          {!prefs?.consent.includes("vision") && <a href="#settings">{experienceCopy(language).vision}</a>}
          {(visionError || photo.vision === "unavailable") && <button type="button" className="button button-outline button-small"
            disabled={!visionAllowed || disabled || assessing || visionBusy} onClick={() => void assess(photo.id)}>{messagesFor(language).retry}</button>}
        </>}
        <button type="button" className="button button-outline button-small" disabled={disabled || assessing || visionBusy} onClick={() => void removeCurrent()}><Trash2 size={16} aria-hidden="true" />{c.remove}</button>
      </div> : !optional && <p className="field-help">{c.photoRequired}</p>}
    </section>
  );
}
