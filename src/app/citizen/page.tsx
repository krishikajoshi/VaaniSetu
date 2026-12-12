import { ExperienceProvider, ExperienceSettings } from "@/components/experience-settings";
import { evaluationUploads } from "@/lib/db/capture";
import { ClipboardList, Shield, SquarePen } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CitizenTracking, InAppNotifications } from "@/components/citizen-tracking";
import { pendingEvidence } from "@/lib/db/work";
import { citizenClosure, trackingForCitizen } from "@/lib/db/tracking";
import { notifications } from "@/lib/db/notifications";
import { messageView, messagesForIncident } from "@/lib/db/messaging";
import { trackingCopy } from "@/lib/track/copy";
import { ReportCard } from "@/components/report-card";
import { ReportForm } from "@/components/report-form";
import { Shell } from "@/components/shell";
import { Notice } from "@/components/ui";
import { semanticKey } from "@/lib/cluster/semantic";
import { intelligence } from "@/lib/ai/sarvam";
import { canShareDemoAudio } from "@/lib/db/intake";
import { readDraft } from "@/lib/db/phase3";
import { visionProvider } from "@/lib/verify/vision";
import { locationCopy } from "@/lib/location/copy";
import { listReports } from "@/lib/db/repository";
import { errorFor, messagesFor } from "@/lib/intake/locales";
import { currentActor, experienceFor } from "@/lib/session";

export const metadata: Metadata = { title: "Citizen portal" };

export default async function CitizenPortal({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string; audioDeleted?: string; feedback?: string; view?: string; again?: string }> }) {
  const actor = await currentActor("citizen");
  if (!actor) redirect("/demo?role=citizen");
  const { saved, error, audioDeleted, feedback, view, again } = await searchParams;
  const preferences = await experienceFor(actor);
  const language = preferences.interface;
  const response = preferences.response ?? preferences.spoken;
  const trackView = view === "tracking" || Boolean(saved || feedback || audioDeleted);
  const copy = messagesFor(language);
  const geo = locationCopy(language);
  const reports = listReports(actor);
  const notices = notifications(actor);
  const prior = again ? reports.find((report) => report.id === again && report.stage === "closed") : undefined;
  const track = trackingCopy(language);
  const configured = Boolean(intelligence());

  return (
    <Shell page="citizen" language={language}>
      <ExperienceProvider preferences={preferences} role="citizen">
      <div className="portal-top" lang={language}>
        <div className="site-width portal-intro">
          <p className="eyebrow"><span className="eyebrow-mark" /> {copy.demo}</p>
          <h1 className="display-heading">{copy.portal}</h1>
          <p className="page-intro">{copy.intro}</p>
          <nav className="portal-jumps" aria-label={copy.portal}>
            <a className="button button-solid" href="/citizen#new-report"><SquarePen size={17} aria-hidden="true" /> {copy.newReport}</a>
            <a className="button button-outline" href="/citizen?view=tracking#my-reports"><ClipboardList size={17} aria-hidden="true" /> {copy.tracking}</a>
          </nav>
        </div>
      </div>
      <div className="site-width experience-page">
        <ExperienceSettings key={JSON.stringify(preferences)} role="citizen" preferences={preferences} />
        <div className="citizen-workspace" data-view={trackView ? "tracking" : "report"}>
        <section id="new-report" className="form-panel" aria-labelledby="report-heading">
          {error && <div lang={language}><Notice type="error">{Object.hasOwn(geo, error) ? geo[error as keyof typeof geo] : errorFor(language, error)}</Notice></div>}
          <ReportForm key={preferences.spoken + (prior?.id ?? "")} prior={prior && { id: prior.id, ticket: prior.ticket }} evaluation={evaluationUploads()} initialLanguage={language} configured={configured} canShare={canShareDemoAudio()}
            semanticConfigured={Boolean(semanticKey())} geocode={Boolean(process.env.GEOAPIFY_API_KEY?.trim())} vision={Boolean(visionProvider())} draft={readDraft(actor)} />
        </section>
        <aside id="my-reports" className="citizen-aside stack" aria-labelledby="tracking-heading" lang={language}>
          <div className="section-heading">
            <span className="step-icon"><ClipboardList size={22} aria-hidden="true" /></span>
            <div><h2 id="tracking-heading">{copy.tracking}</h2></div>
          </div>
          {saved === "1" && <Notice type="success">{copy.saved}</Notice>}
          {audioDeleted === "1" && <Notice type="success">{copy.deleted}</Notice>}
          {feedback === "1" && <Notice type="success">{track.feedbackSaved}</Notice>}
          <InAppNotifications items={notices.items} unread={notices.unread} language={language} response={response} />
          {reports.length > 0 ? reports.map((report) => {
            const tracking = trackingForCitizen(actor, report.id);
            const replies = messagesForIncident(actor, report.incidentId, report.id).map((record) => messageView(record, response, configured, preferences.consent.includes("ai")));
            return <ReportCard key={report.id} report={report} citizenLanguage={language} canEnrich={configured && preferences.consent.includes("ai")}>
              {tracking && <CitizenTracking report={report} tracking={tracking} language={language} voice={preferences.spoken} response={response}
                evaluation={evaluationUploads()} configured={configured} messages={replies} closure={citizenClosure(actor,report.id)} needsEvidence={Boolean(pendingEvidence(actor, report.id))} />}
            </ReportCard>;
          }) : (
            <div className="empty-state"><ClipboardList size={26} aria-hidden="true" /><h3>{copy.empty}</h3></div>
          )}
          <div className="privacy-note"><Shield size={21} aria-hidden="true" /><p>{copy.privacy}</p></div>
        </aside>
        </div>
      </div>
      </ExperienceProvider>
    </Shell>
  );
}
