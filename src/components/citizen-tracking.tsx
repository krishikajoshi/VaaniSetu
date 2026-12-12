import Image from "next/image";
import { Bell } from "lucide-react";
import { StatusQuery } from "@/components/status-query";
import { TrackingMessage } from "@/components/tracking-message";
import type { MessageView } from "@/lib/db/messaging";
import type { TrackingNotice } from "@/lib/db/notifications";
import { citizenClosure, type TrackingData } from "@/lib/db/tracking";
import type { Report } from "@/lib/db/repository";
import type { LanguageCode } from "@/lib/domain";
import { experienceCopy } from "@/lib/experience/copy";
import { clusterCopy } from "@/lib/cluster/copy";
import { authorities } from "@/lib/routing/catalogue";
import { locationCopy } from "@/lib/location/copy";
import type { Findings } from "@/lib/verify/model";
import { trackingCopy, trackingDate } from "@/lib/track/copy";
import { stages, type Stage } from "@/lib/track/policy";
import { authorityFact } from "@/lib/track/status";
import { EvidenceFollowup } from "./evidence-followup";
import { trackingTeamLabel } from "@/lib/track/operations";

const milestones = ["received","under_verification","assigned","in_progress","work_completed","closed"] as const;

export function InAppNotifications({ items, unread, language, response = language }: { items: TrackingNotice[]; unread: number; language: LanguageCode; response?: LanguageCode }) {
  const copy = trackingCopy(language);

  function label(item: TrackingNotice) {
    if (item.kind === "status") return item.value && stages.includes(item.value as Stage) ? copy[item.value as Stage] : copy.status;
    if (item.kind === "assignment") {
      if (item.value === "simulation") return `${copy.assignment} · ${copy.desk}`;
      const authority = authorities.find((entry) => entry.id === item.value);
      return authority ? `${copy.assignment} · ${authority.name}` : copy.routedManual;
    }
    if (item.kind === "inspection" || item.kind === "more_evidence") return experienceCopy(language)[item.kind];
    return item.kind === "resolution" ? item.value === "closed" ? trackingCopy(response).resolvedNotice : copy.work_completed : copy[item.kind];
  }

  return (
    <details className="review-details tracking-notifications" id="notifications">
      <summary><Bell aria-hidden="true" size={16} /> {copy.notifications} {unread > 0 && <strong className="notification-count">{unread} {copy.unread}</strong>}</summary>
      <div className="review-form">
        {items.length === 0 && <p className="field-help">{copy.empty}</p>}
        {unread > 0 && <form method="post" action="/api/tracking">
          <input type="hidden" name="action" value="read" /><input type="hidden" name="id" value="all" />
          <button type="submit" className="button button-outline button-small">{copy.allRead}</button>
        </form>}
        <ul className="tracking-notice-list">
          {items.map((item) => <li key={item.id}>
            <div><strong>{label(item)}</strong><p className="tracking-meta">{item.ticket} · {trackingDate(language, item.at)}
              {Boolean(item.unread) && <> · {copy.unread}</>}</p></div>
            {item.unread ? <form method="post" action="/api/tracking">
              <input type="hidden" name="action" value="read" /><input type="hidden" name="id" value={item.id} />
              <button type="submit" className="button button-outline button-small">{copy.openTicket}</button>
            </form> : <a className="button button-outline button-small" href={`#report-${item.reportId}`}>{copy.openTicket}</a>}
          </li>)}
        </ul>
      </div>
    </details>
  );
}

export function CitizenTracking({ report, tracking, messages, language, voice, response, evaluation, configured, needsEvidence, closure }: {
  report: Report; tracking: TrackingData; messages: MessageView[]; language: LanguageCode; voice: LanguageCode; response: LanguageCode; evaluation: boolean; configured: boolean; needsEvidence: boolean; closure?:ReturnType<typeof citizenClosure>;
}) {
  const copy = trackingCopy(language);
  const cluster = clusterCopy(language);
  const current = milestones.indexOf(tracking.stage === "reopened" ? "under_verification" : tracking.stage);
  const newest = messages.slice(-2).reverse();
  return (
    <section className="tracking-section" aria-label={cluster.history}>
      <ol className="case-progress" aria-label={copy.status}>{milestones.map((stage,index)=><li key={stage}
        aria-current={index === current ? "step" : undefined} data-reached={index <= current}>{copy[stage]}</li>)}</ol>
      {tracking.stage === "closed" && <div className="closure-note">
        <p lang={response}>{trackingCopy(response).resolvedNotice}</p>
        <a className="button button-outline button-small" href={`/citizen?again=${report.id}#new-report`}>{copy.reportAgain}</a>
      </div>}
      {closure?.note && <p className="field-help" dir="auto">{closure.note}</p>}
      {closure?.source && <section id={`repair-evidence-${report.id}`} className="repair-evidence">
        <h4>Approved repair evidence</h4>
        <div className="evidence-comparison">
          {report.photoId && <figure><Image src={`/api/photos/${report.photoId}`} unoptimized width={320} height={220} alt="Before repair" />
            <figcaption>Before repair · {trackingDate(language,report.createdAt)} IST</figcaption></figure>}
          <figure><Image src={`/api/reports/${report.id}/completion`} unoptimized width={320} height={220} alt="After repair" />
            <figcaption>After repair · {closure.source === "evaluation" ? "Hackathon evaluation photo" : "Team camera capture"}</figcaption></figure>
        </div>
        <p className="field-help">Submitted {trackingDate(language,closure.submitted)} IST · Approved {trackingDate(language,closure.approved)} IST</p>
      </section>}
      <div className="tracking-facts">
        <p>{authorityFact(tracking, language)}</p>
        <p>{copy.verification} · {copy[tracking.verification]}</p>
      </div>
      <details className="review-details">
        <summary>{cluster.history}</summary>
        <ol className="history-list">
          {[...tracking.history,...tracking.fieldHistory].sort((a,b)=>a.id-b.id).map((event) => <li key={event.id}>
            {"stage" in event ? <>
            <div><strong>{copy[event.stage]}</strong><p className="field-help">{event.role === "field_verification" || event.role === "resolution"
              ? trackingTeamLabel(language,event.role) : copy[event.role ?? "system"]}</p></div>
            </> : <strong>{event.kind === "team_assignment" ? experienceCopy(language).inspection :
              event.kind === "team_progress" ? trackingTeamLabel(language,"resolution") + " · " + copy.updates :
              trackingTeamLabel(language,"field_verification") + " · " + (event.kind === "team_report_reviewed" ? copy.reviewed : copy.updates)}</strong>}
            <time dateTime={event.at}>{trackingDate(language, event.at)}</time>
          </li>)}
        </ol>
      </details>
      {needsEvidence && <EvidenceFollowup id={report.id} language={language} evaluation={evaluation} transcript={report.transcript}
        category={report.category ?? ""} pin={report.lat === null || report.lon === null ? null : { lat: report.lat, lon: report.lon }} />}
      {tracking.feedback.length > 0 && <details className="review-details">
        <summary>{copy.yourFeedback}</summary>
        <ol className="history-list">
          {tracking.feedback.map((item) => {
            const photo = item.photoFindings ? JSON.parse(item.photoFindings) as Findings : null;
            return <li key={item.id}>
              <div><strong>{copy[item.action]}</strong>
                {item.body && <p dir="auto" lang={item.language}>{item.body}</p>}
                {item.outcome && <p className="field-help">{copy[item.outcome]}</p>}
                {item.reviewReason && <p lang="en-IN" dir="auto">{item.reviewReason}</p>}
                {item.photoId && photo && <details className="review-details">
                  <summary>{locationCopy(language).evidence}</summary>
                  <Image src={`/api/photos/${item.photoId}`} width={photo.width} height={photo.height} unoptimized
                    className="report-photo" alt={locationCopy(language).evidence} />
                  <form method="post" action={`/api/photos/${item.photoId}`}>
                    <input type="hidden" name="action" value="remove" />
                    <button type="submit" className="button button-outline button-small">{locationCopy(language).remove}</button>
                  </form>
                </details>}
              </div>
              <time dateTime={item.at}>{trackingDate(language, item.at)}</time>
            </li>;
          })}
        </ol>
      </details>}
      <details className="review-details" open={messages.length > 0 || undefined}>
        <summary>{copy.updates}</summary>
        {messages.length ? newest.map((message) => <TrackingMessage key={`${message.id}-${message.revision}-${language}`} initial={message}
          language={response} locale={language} configured={configured} />) : <p className="field-help">{copy.empty}</p>}
        {messages.length > newest.length && <details className="review-details"><summary>{cluster.history} · {messages.length - newest.length}</summary>
          {messages.slice(0,-2).reverse().map((message)=><TrackingMessage key={`${message.id}-${message.revision}-${language}`} initial={message}
            language={response} locale={language} configured={configured} />)}</details>}
      </details>
      <StatusQuery key={voice} reportId={report.id} voice={voice} language={language} configured={configured} />
    </section>
  );
}
