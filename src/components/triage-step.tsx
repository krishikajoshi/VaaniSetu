"use client";

import Image from "next/image";
import { useState } from "react";
import { Building2, GitMerge } from "lucide-react";
import type { Decision } from "@/lib/cluster/model";
import { clusterCopy, sharedDate, sharedStatusLabel } from "@/lib/cluster/copy";
import type { Triage } from "@/lib/db/phase4-receipts";
import type { LanguageCode } from "@/lib/domain";
import { categoriesFor } from "@/lib/intake/locales";
import { authorities } from "@/lib/routing/catalogue";
import { trackingCopy } from "@/lib/track/copy";
import { Status } from "./ui";

export type ClusterSelection = { target: string; decision: Decision | null };

export function TriageStep({ language, preview, selection, choose, routeChoice, setRouteChoice, reason, setReason, busy, receipt, photoId }: {
  receipt: string; photoId: string; language: LanguageCode; preview: Triage; selection: ClusterSelection; choose: (selection: ClusterSelection) => void;
  routeChoice: string; setRouteChoice: (choice: string) => void; reason: string; setReason: (reason: string) => void; busy: boolean;
}) {
  const copy = clusterCopy(language);
  const labels = categoriesFor(language);
  const suggested = authorities.find((authority) => authority.id === preview.direction.proposed);
  const options = authorities.filter((authority) => preview.direction.options.includes(authority.id) && authority.id !== suggested?.id);
  const [failedPreview, setFailedPreview] = useState("");
  const chosen = preview.candidates.find((candidate) => candidate.id === selection.target);

  return (
    <div className="stack">
      <fieldset className="triage-panel" disabled={busy}>
        <legend><GitMerge size={18} aria-hidden="true" /> {copy.matches}</legend>
        {preview.candidates.length ? <>
          <div className="triage-results">
            {preview.candidates.map((candidate) => (
              <label className="triage-option" key={candidate.id}>
                <input type="radio" name="candidate" checked={candidate.id === selection.target}
                  onChange={() => choose({ target: candidate.id, decision: null })} />
                <span>
                  <span className="triage-ticket"><strong>{candidate.ticket}</strong>
                    <Status status={candidate.status} label={candidate.stage ? trackingCopy(language)[candidate.stage] : sharedStatusLabel(language, candidate.status)} />
                  </span>
                  <span className="triage-category">{candidate.title ?? labels[candidate.category]} · {candidate.quality === "probable" ? copy.probable : copy.ambiguous}</span>
                  <span className="triage-detail">
                    {copy.approximate} · {[candidate.city, candidate.state].filter(Boolean).join(", ") || copy.locationPrivate}
                    {candidate.landmark ? ` · ${candidate.landmark}` : ""}
                    {candidate.nearPin ? ` · ${copy.nearPin}` : ""}
                  </span>
                  <span className="triage-detail">{copy.first} · {sharedDate(language, candidate.reportedAt)} · {copy.count} · {candidate.reportCount}</span>
                  {candidate.estimatedResolution && <span className="triage-detail">{copy.eta} · {sharedDate(language, candidate.estimatedResolution)}</span>}
                  <span className="triage-detail">{candidate.method === "semantic" ? copy.semantic : copy.text}</span>
                </span>
              </label>
            ))}
          </div>
          {chosen && <div className="duplicate-photos">
            <figure><figcaption>{copy.yourPhoto}</figcaption>
              <Image src={`/api/photos/${photoId}`} alt={copy.yourPhoto} width={320} height={240} unoptimized />
            </figure>
            <figure><figcaption>{copy.otherPhoto}</figcaption>
              {chosen.preview && failedPreview !== chosen.id ?
                <Image src={`/api/triage/photo/${chosen.id}?receipt=${receipt}`} alt={copy.otherPhoto}
                  width={320} height={240} unoptimized onError={() => setFailedPreview(chosen.id)} />
                : <p className="field-help">{copy.noPreview}</p>}
            </figure>
          </div>}
          {chosen && <p className="field-help">{copy[chosen.photoComparison ?? "unavailable"]}</p>}
          <div className="triage-decisions">
            {([["same", copy.same], ["different", copy.different], ["review", copy.unsure]] as const).map(([decision, label]) =>
              <button key={decision} type="button" className="button button-outline button-small"
                aria-pressed={selection.decision === decision} disabled={!chosen || (decision === "same" && (chosen.quality !== "probable" || chosen.alreadyLinked))}
                onClick={() => choose({ ...selection, decision })}>{label}</button>
            )}
          </div>
          <p className="field-help" aria-live="polite">{!chosen ? copy.selectCandidate : chosen.alreadyLinked ? copy.alreadyLinked :
            chosen.quality !== "probable" ? copy.reviewOnly : selection.decision === "same" ? copy.voiceReady : ""}</p>
        </> : <p>{copy.none}</p>}
        {preview.semantics === "unavailable" && <p className="field-help">{copy.semanticUnavailable}</p>}
      </fieldset>
      <section className="triage-panel" aria-labelledby="triage-authority">
        <h4 id="triage-authority"><Building2 size={18} aria-hidden="true" /> {copy.route}</h4>
        {suggested ? <p>{copy.proposed} · <a href={suggested.source} target="_blank" rel="noreferrer">{suggested.name}</a></p> : <p>{copy.manual}</p>}
        <details>
          <summary>{copy.correction}</summary>
          <div className="field">
            <label htmlFor="route-choice">{copy.department}</label>
            <select id="route-choice" value={routeChoice} disabled={busy} onChange={(event) => setRouteChoice(event.target.value)}>
              <option value="">{copy.noPreference}</option>
              <option value="manual">{copy.checkAuthority}</option>
              {options.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="route-reason">{copy.why}</label>
            <textarea id="route-reason" value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} rows={2} maxLength={500} />
          </div>
        </details>
      </section>
    </div>
  );
}
