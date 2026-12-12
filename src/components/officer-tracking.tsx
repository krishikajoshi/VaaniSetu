import { DecisionNote } from "./decision-note";
import type { Work } from "@/lib/db/work";
import type { ReactNode } from "react";
import Image from "next/image";
import type { MessageRecord } from "@/lib/db/messaging";
import type { Report } from "@/lib/db/repository";
import type { OfficerResolution } from "@/lib/db/tracking";
import { formatDate, languageName } from "@/lib/domain";
import { trackingCopy } from "@/lib/track/copy";
import { type Stage } from "@/lib/track/policy";
import { evidenceFlags, routingReasons } from "@/lib/routing/route";
import type { Findings } from "@/lib/verify/model";

const copy = trackingCopy("en-IN");
export function stageLabel(stage: Stage) {
  return copy[stage];
}

function Decision({ children, action, report, label, submit, configured = false }: {
  children?: ReactNode; action: string; report: Report; label: string; submit: string; configured?:boolean;
}) {
  return (
    <form className="review-form" method="post" action="/api/tracking">
      <input name="action" type="hidden" value={action} />
      <input name="id" type="hidden" value={report.incidentId} />
      {children}
      <DecisionNote id={report.incidentId} label={label} configured={configured} options={action === "estimate" ? ["Resolution team provided an estimate", "Estimate changed", "Estimate withdrawn"] : ["Historical feedback reviewed"]} />
      <label className="checkbox-label"><input name="confirmed" type="checkbox" value="yes" required />I confirm this simulated decision.</label>
      <button className="button button-solid button-small" type="submit">{submit}</button>
    </form>
  );
}

export function OfficerTracking({ report, resolution, configured }: { report: Report; resolution: OfficerResolution; configured:boolean }) {
  const { feedback } = resolution;
  return (
    <section className="triage-panel officer-tracking" aria-label="Incident progress">
      <h4>Incident progress</h4>
      <p>Evidence review · {copy[report.verification]}</p>
      {report.stage !== "closed" && <details className="review-details">
        <summary>Set or clear an estimated resolution date</summary>
        <Decision action="estimate" report={report} configured={configured} label="Reason for this estimate" submit="Save estimate">
          <label className="field">Estimated date<input type="date" name="estimate" defaultValue={report.estimatedResolution ?? ""} /></label>
        </Decision>
      </details>}
      {feedback.length > 0 && <details className="review-details">
        <summary>Historical citizen feedback</summary>
        <div className="review-form">
          {feedback.map((item) => {
            const photo = item.photoFindings ? JSON.parse(item.photoFindings) as Findings : null;
            return (
              <article key={item.id} className="tracking-message">
                <p><strong>{copy[item.action]}</strong> · Round {item.cycle} · <a href={`#report-${item.reportId}`}>Source report</a></p>
                <time dateTime={item.at}>{formatDate(item.at)} IST</time>
                {item.body && <p dir="auto" lang={item.language}>{item.body}</p>}
                {item.photoId && photo && <>
                  <Image src={`/api/photos/${item.photoId}?view=officer`} width={photo.width} height={photo.height}
                    unoptimized className="report-photo" alt="Supplemental resolution evidence" />
                  {evidenceFlags(photo).map((flag) => <p className="field-help" key={flag}>{routingReasons[flag]}</p>)}
                </>}
                {item.outcome && <p>{copy[item.outcome]} · {item.reviewReason}</p>}
              </article>
            );
          })}
        </div>
      </details>}
    </section>
  );
}

export function OfficerVerification({ report, work }: { report: Report; work: Work }) {
  return <section className="triage-panel">
    <h4>Verification decision</h4>
    <p>{copy[report.verification]}</p>
    {work.method === "remote" && <p>Remote evidence reviewed</p>}
    {work.method === "field" && <p>Field inspection complete · issue confirmed</p>}
    {work.team === "field_verification" && <p>Simulated field verification team assigned</p>}
  </section>;
}

export function OfficerSentMessages({ messages, shared = false }: { messages: MessageRecord[]; shared?: boolean }) {
  if (!messages.length) return null;
  return (
    <details className="review-details">
      <summary>{shared ? "Sent shared updates" : "Sent private replies"}</summary>
      {messages.map((item) => <article key={item.id} className="tracking-message">
        <p className="tracking-meta">{languageName(item.language)} · <time dateTime={item.at}>{formatDate(item.at)} IST</time></p>
        <p dir="auto" lang={item.language}>{item.body}</p>
      </article>)}
    </details>
  );
}
