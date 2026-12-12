import { displayAddress } from "@/lib/location/names";
import { MapPin, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { ReportLocation } from "@/components/report-location";
import { AuthorizedAudio } from "@/components/authorized-audio";
import { SavedAudio } from "@/components/saved-audio";
import { Status } from "@/components/ui";
import { clusterCopy, sharedDate } from "@/lib/cluster/copy";
import { trackingCopy } from "@/lib/track/copy";
import { locationClues } from "@/lib/location/clues";
import { readJson } from "@/lib/location/model";
import { formatDate, languageName, type LanguageCode } from "@/lib/domain";
import type { Report } from "@/lib/db/repository";
import { complaintTitle, languageCode } from "@/lib/intake/details";
import { categoriesFor, messagesFor } from "@/lib/intake/locales";

export function ReportCard({ report, children, citizenLanguage, allowOfficerAudio, canEnrich }: {
  report: Report; children?: ReactNode; citizenLanguage?: LanguageCode; allowOfficerAudio?: boolean; canEnrich?:boolean;
}) {
  const locale = citizenLanguage ?? "en-IN";
  const copy = messagesFor(locale);
  const labels = categoriesFor(locale);
  const cluster = clusterCopy(locale);
  const title = report.title ?? complaintTitle(report.transcript,report.category) ?? cluster.report;
  const clues = locationClues(readJson(report.locationClues),
    [report.transcript, report.location ?? "", report.city, report.locality ?? ""], [report.location ?? "", report.city, report.locality ?? ""]);
  const audioEndpoint = `/api/reports/${report.id}/audio`;
  const phase2 = Boolean(report.selectedLanguage);

  return (
    <article className="report-card" id={`report-${report.id}`}>
      <div className="report-card-top">
        <div>
          <p className="report-ref">{citizenLanguage ? <strong>{report.ticket}</strong> : languageName(report.language)}</p>
          <h3 lang={report.title ? report.language : locale} dir="auto">{title}</h3>
        </div>
        {citizenLanguage && <Status status={report.status} label={trackingCopy(locale)[report.stage]} />}
      </div>
      {citizenLanguage && <div className="shared-summary">
        <span>{cluster.count} · {report.reportCount}</span>
        <span>{cluster.first} · {sharedDate(locale, report.firstReportedAt)}</span>
        {report.estimatedResolution && <span>{cluster.eta} · {sharedDate(locale, report.estimatedResolution)}</span>}
      </div>}
      {report.priorTicket && <p className="report-ref">{trackingCopy(locale).reportAgain} · {report.priorTicket}</p>}
      {report.category && <p className="report-label">{labels[report.category]}</p>}
      <p className="report-location" dir="auto"><MapPin size={16} aria-hidden="true" /> {displayAddress(report.location,report.city)}</p>
      {citizenLanguage && <>
        <p className="report-meta">Reported {formatDate(report.createdAt)} IST · Updated {formatDate(report.updatedAt)} IST</p>
        {children}
      </>}
      {citizenLanguage && <details className="review-details">
        <summary>Original report and evidence</summary>
        <ReportDetails />
      </details>}
      {!citizenLanguage && <ReportDetails />}
      {!citizenLanguage && children}
    </article>
  );

  function ReportDetails() {
    return <>
      {phase2 && <h4 className="report-label">{copy.transcript}</h4>}
      <p className="report-text" lang={report.language} dir="auto">{report.transcript}</p>
      {report.originalTranscript && (!citizenLanguage || report.originalTranscript !== report.transcript) && (
        <details className="intake-original">
          <summary>{copy.original}</summary>
          <p className="report-text" lang={languageCode(report.detectedLanguage) ?? report.language} dir="auto">{report.originalTranscript}</p>
        </details>
      )}
      {report.englishTranslation && <><h4 className="report-label">{copy.translation}</h4><p className="report-text" lang="en-IN">{report.englishTranslation}</p></>}
      {report.aiSummary && <><h4 className="report-label">{copy.summary}</h4><p className="report-text" lang="en-IN">{report.aiSummary}</p></>}
      {phase2 && !citizenLanguage && (
        <dl className="report-analysis">
          <div><dt>Preferred language</dt><dd>{languageName(report.selectedLanguage ?? report.language)}</dd></div>
          <div><dt>Speech detection</dt><dd>{report.detectedLanguage ? languageName(report.detectedLanguage) : "Unavailable"}</dd></div>
          <div><dt>Confirmed category</dt><dd>{report.category ?? "Unclassified"}</dd></div>
          <div><dt>Suggested category</dt><dd>{report.suggestedCategory ?? "None"}{report.suggestedCategory && (report.suggestionSource === "sarvam" ? " · Sarvam AI" : " · Rule-based")}</dd></div>
          {clues.length > 0 && <div><dt>Reported location clues</dt><dd dir="auto">{clues.join(" · ")}</dd></div>}
          {Boolean(report.needsClarification) && <div><dt>Analysis flag</dt><dd>Clarification suggested before citizen confirmation</dd></div>}
        </dl>
      )}
      <p className="report-meta">
        <time dateTime={report.createdAt}>{formatDate(report.createdAt)} IST</time>
      </p>
      <ReportLocation report={report} citizenLanguage={citizenLanguage} />
      {Boolean(report.hasAudio) && (citizenLanguage ? (
        <div className="report-audio">
          <SavedAudio endpoint={audioEndpoint} language={locale} />
          <form action={audioEndpoint} method="post">
            <input name="action" type="hidden" value="delete" />
            <button className="button button-outline button-small" type="submit"><Trash2 size={16} aria-hidden="true" />{copy.deleteAudio}</button>
          </form>
        </div>
      ) : allowOfficerAudio && <AuthorizedAudio endpoint={audioEndpoint} />)}
      {citizenLanguage && canEnrich && (report.analysisState === "unavailable" || !report.englishTranslation && report.language !== "en-IN") &&
        <form action={`/api/reports/${report.id}/enrich`} method="post">
        <p className="field-help">English translation or summary is incomplete.</p>
        <button className="button button-outline button-small" name="consent" value="yes" type="submit">Retry with Sarvam</button>
      </form>}
    </>;
  }
}
